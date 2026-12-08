import * as fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import * as path from "node:path";
import type { ErrorCode } from "gm-protocol";
import { GM_PROTOCOL_VERSION, RPC } from "gm-protocol";
import { fail, isRpcFailure, RpcFailure } from "./errors";
import { assertWithin, projectDir } from "./paths";
import { dispatch } from "./rpc";
import { procExec, procKill, procPoll, procSpawn } from "./proc";
import { resolveTcbEntry, tcbEnsure } from "./tcb";
import { ensureToken, tokenValid } from "./token";
import { emitEvent } from "./core";

/**
 * D21: hermes is an MCP client. This is a minimal Streamable-HTTP JSON-RPC 2.0
 * server that reuses the exact same primitives and guards as /api/rpc.
 */

interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run(args: Record<string, unknown>): Promise<unknown>;
}

const MAX_BODY_BYTES = 1024 * 1024;
const DEPLOY_ENV_ID = "meta3d-local-9gacdhjl439cff76";

function refSchema(): Record<string, unknown> {
  return {
    type: "object",
    required: ["root", "path"],
    properties: {
      root: { type: "string", enum: ["project", "template", "work", "projects"] },
      projectId: { type: "string" },
      runId: { type: "string" },
      path: { type: "string" }
    }
  };
}

function stringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value) {
    fail("E_BAD_REQUEST", `缺少参数 ${key}`);
  }
  return value;
}

function objectArg(args: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = args[key];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("E_BAD_REQUEST", `缺少参数 ${key}`);
  }
  return value as Record<string, unknown>;
}

async function waitFor(url: string, attempts: number): Promise<boolean> {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return true;
      }
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

const TOOLS: McpTool[] = [
  {
    name: "fs_read",
    description: "Read a UTF-8 file inside a whitelisted root.",
    inputSchema: { type: "object", required: ["ref"], properties: { ref: refSchema() } },
    run: (args) => dispatch(RPC.fs.read, { ref: objectArg(args, "ref") })
  },
  {
    name: "fs_list",
    description: "List a directory inside a whitelisted root.",
    inputSchema: { type: "object", required: ["ref"], properties: { ref: refSchema() } },
    run: (args) => dispatch(RPC.fs.list, { ref: objectArg(args, "ref") })
  },
  {
    name: "fs_write",
    description: "Write a UTF-8 file inside a whitelisted writable root.",
    inputSchema: {
      type: "object",
      required: ["ref", "content"],
      properties: { ref: refSchema(), content: { type: "string" } }
    },
    run: (args) =>
      dispatch(RPC.fs.write, { ref: objectArg(args, "ref"), content: String(args.content ?? "") })
  },
  {
    name: "work_create",
    description: "Copy the project into an isolated work run.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: { projectId: { type: "string" }, runId: { type: "string" } }
    },
    run: (args) =>
      dispatch(RPC.work.create, {
        projectId: stringArg(args, "projectId"),
        ...(typeof args.runId === "string" ? { runId: args.runId } : {})
      })
  },
  {
    name: "work_diff",
    description: "Diff a work run against the real project.",
    inputSchema: {
      type: "object",
      required: ["projectId", "runId"],
      properties: { projectId: { type: "string" }, runId: { type: "string" } }
    },
    run: (args) =>
      dispatch(RPC.work.diff, {
        projectId: stringArg(args, "projectId"),
        runId: stringArg(args, "runId")
      })
  },
  {
    name: "work_apply",
    description: "Apply a work run to the project (snapshot guarded).",
    inputSchema: {
      type: "object",
      required: ["projectId", "runId"],
      properties: {
        projectId: { type: "string" },
        runId: { type: "string" },
        paths: { type: "array", items: { type: "string" } }
      }
    },
    run: (args) =>
      dispatch(RPC.work.apply, {
        projectId: stringArg(args, "projectId"),
        runId: stringArg(args, "runId"),
        ...(Array.isArray(args.paths) ? { paths: args.paths } : {})
      })
  },
  {
    name: "state_undo",
    description: "Undo one checkpoint of the current task.",
    inputSchema: { type: "object", required: ["projectId"], properties: { projectId: { type: "string" } } },
    run: (args) => dispatch(RPC.state.undo, { projectId: stringArg(args, "projectId") })
  },
  {
    name: "state_redo",
    description: "Redo one checkpoint of the current task.",
    inputSchema: { type: "object", required: ["projectId"], properties: { projectId: { type: "string" } } },
    run: (args) => dispatch(RPC.state.redo, { projectId: stringArg(args, "projectId") })
  },
  {
    name: "deploy_run",
    description: "Deploy the project to the configured TCB hosting environment.",
    inputSchema: { type: "object", required: ["projectId"], properties: { projectId: { type: "string" } } },
    run: async (args) => {
      const projectId = stringArg(args, "projectId");
      assertWithin(projectDir(projectId), ".");
      const entry = resolveTcbEntry();
      if (!entry) {
        return { ok: false, url: "", error: "未找到 tcb CLI" };
      }
      const auth = await tcbEnsure({});
      if (!auth.ok) {
        return { ok: false, url: "", error: auth.hint ?? "tcb 未登录" };
      }
      const target = `/games/${projectId}/`;
      const result = procExec({
        cmd: "node",
        args: [entry, "hosting", "deploy", ".", target, "-e", DEPLOY_ENV_ID],
        cwd: { root: "project", projectId, path: "." },
        timeoutMs: 120000
      });
      const ok = result.exitCode === 0;
      if (ok) {
        emitEvent(projectId, "deploy.done", { url: `https://${DEPLOY_ENV_ID}.tcloudbaseapp.com${target}` });
      }
      return {
        ok,
        url: ok ? `https://${DEPLOY_ENV_ID}.tcloudbaseapp.com${target}` : "",
        error: ok ? undefined : (result.stderr || result.stdout || "部署失败").slice(0, 400)
      };
    }
  },
  {
    name: "game_run",
    description: "Start the project's dist/server.js and return its URL.",
    inputSchema: {
      type: "object",
      required: ["projectId"],
      properties: { projectId: { type: "string" }, port: { type: "number" } }
    },
    run: async (args) => {
      const projectId = stringArg(args, "projectId");
      const startPort = typeof args.port === "number" ? args.port : 43400;
      for (let port = startPort; port < startPort + 10; port += 1) {
        const spawned = procSpawn({
          cmd: "node",
          args: ["dist/server.js"],
          cwd: { root: "project", projectId, path: "." },
          env: { PORT: String(port) }
        });
        const url = `http://127.0.0.1:${port}/`;
        if (await waitFor(url, 40)) {
          emitEvent(projectId, "run.started", { url, pid: spawned.pid });
          return { url, pid: spawned.pid, jobId: spawned.jobId };
        }
        procKill({ jobId: spawned.jobId, tree: true });
      }
      return { url: "", error: "没有可用端口" };
    }
  },
  {
    name: "game_stop",
    description: "Stop a game server previously started by game_run.",
    inputSchema: { type: "object", required: ["jobId"], properties: { jobId: { type: "string" } } },
    run: async (args) => {
      const jobId = stringArg(args, "jobId");
      const poll = procPoll({ jobId });
      if (poll.status === "running") {
        procKill({ jobId, tree: true });
      }
      return { ok: true, jobId };
    }
  }
];

const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.name, tool]));

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(text);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new RpcFailure("E_PAYLOAD_TOO_LARGE", "请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function rpcError(id: unknown, code: number, message: string, data?: unknown): Record<string, unknown> {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data ? { data } : {}) } };
}

export async function handleMcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" });
    res.end("method not allowed");
    return;
  }
  const expected = ensureToken();
  if (!tokenValid(req, expected)) {
    sendJson(res, 401, rpcError(null, -32001, "缺少或错误的 X-GM-Token"));
    return;
  }
  let payload: any;
  try {
    const text = await readBody(req);
    payload = text ? JSON.parse(text) : {};
  } catch (err) {
    const message = err instanceof Error ? err.message : "JSON 解析失败";
    sendJson(res, 400, rpcError(null, -32700, message));
    return;
  }
  if (!payload || typeof payload !== "object" || payload.jsonrpc !== "2.0") {
    sendJson(res, 400, rpcError(payload?.id ?? null, -32600, "非法 JSON-RPC 2.0 请求"));
    return;
  }
  const id = payload.id ?? null;
  if (payload.id === undefined) {
    // Notification (e.g. notifications/initialized): no response body.
    res.writeHead(202);
    res.end();
    return;
  }

  try {
    switch (payload.method) {
      case "initialize":
        sendJson(res, 200, {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "gamemagic", version: "0.2.0" },
            instructions: "GameMagic daemon primitives. All fs paths are root-scoped."
          }
        });
        return;
      case "ping":
        sendJson(res, 200, { jsonrpc: "2.0", id, result: {} });
        return;
      case "tools/list":
        sendJson(res, 200, {
          jsonrpc: "2.0",
          id,
          result: {
            tools: TOOLS.map((tool) => ({
              name: tool.name,
              description: tool.description,
              inputSchema: tool.inputSchema
            }))
          }
        });
        return;
      case "tools/call": {
        const name = payload.params?.name;
        const tool = TOOL_MAP.get(String(name));
        if (!tool) {
          sendJson(res, 200, rpcError(id, -32602, `未知 tool: ${String(name)}`));
          return;
        }
        const args = (payload.params?.arguments ?? {}) as Record<string, unknown>;
        try {
          const result = await tool.run(args);
          sendJson(res, 200, {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(result) }],
              isError: false
            }
          });
        } catch (err) {
          if (isRpcFailure(err)) {
            sendJson(res, 200, rpcError(id, -32000, err.message, { code: err.code }));
          } else {
            const message = err instanceof Error ? err.message : String(err);
            sendJson(res, 200, rpcError(id, -32603, message));
          }
        }
        return;
      }
      default:
        sendJson(res, 200, rpcError(id, -32601, `未知方法: ${String(payload.method)}`));
        return;
    }
  } catch (err) {
    if (isRpcFailure(err)) {
      sendJson(res, err.status, rpcError(id, -32000, err.message, { code: err.code }));
    } else {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, rpcError(id, -32603, message));
    }
  }
}

export function listMcpTools(): { name: string; description: string }[] {
  return TOOLS.map((tool) => ({ name: tool.name, description: tool.description }));
}

export const MCP_TOOL_NAMES = TOOLS.map((tool) => tool.name);
export const MCP_PROTOCOL_VERSION = GM_PROTOCOL_VERSION;
export type { ErrorCode };
