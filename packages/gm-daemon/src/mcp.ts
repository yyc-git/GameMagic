import type { IncomingMessage, ServerResponse } from "node:http";
import type { ErrorCode } from "gm-protocol";
import { GM_PROTOCOL_VERSION, RPC } from "gm-protocol";
import { fail, isRpcFailure, RpcFailure } from "./errors";
import { dispatch as dispatchRpc } from "./rpc";
import { ensureMcpToken, tokenValid } from "./token";

/** Every MCP tool runs under the restricted agent principal (audit N3). */
function call(method: string, params: Record<string, unknown>): Promise<unknown> {
  return dispatchRpc(method, params, "mcp");
}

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

/**
 * MCP write surface is scoped to the isolated work root. The real `project`
 * root is read-only for MCP clients (audit #3): an agent must go through the
 * work copy + seven-gate cage before anything reaches a real project.
 */
function workWritableRef(args: Record<string, unknown>): Record<string, unknown> {
  const ref = objectArg(args, "ref");
  if (ref.root !== "work") {
    fail("E_FORBIDDEN", "MCP 只允许写入 work 根，project 根只读");
  }
  return ref;
}

const TOOLS: McpTool[] = [
  {
    name: "fs_read",
    description: "Read a UTF-8 file inside a whitelisted root.",
    inputSchema: { type: "object", required: ["ref"], properties: { ref: refSchema() } },
    run: (args) => call(RPC.fs.read, { ref: objectArg(args, "ref") })
  },
  {
    name: "fs_list",
    description: "List a directory inside a whitelisted root.",
    inputSchema: { type: "object", required: ["ref"], properties: { ref: refSchema() } },
    run: (args) => call(RPC.fs.list, { ref: objectArg(args, "ref") })
  },
  {
    name: "fs_write",
    description: "Write a UTF-8 file inside the work root (project root is read-only).",
    inputSchema: {
      type: "object",
      required: ["ref", "content"],
      properties: { ref: refSchema(), content: { type: "string" } }
    },
    run: (args) => {
      if (typeof args.content !== "string") {
        fail("E_BAD_REQUEST", "参数 content 必须是字符串");
      }
      return call(RPC.fs.write, { ref: workWritableRef(args), content: args.content });
    }
  },
  {
    name: "fs_mkdir",
    description: "Create a directory inside the work root (project root is read-only).",
    inputSchema: {
      type: "object",
      required: ["ref"],
      properties: { ref: refSchema(), recursive: { type: "boolean" } }
    },
    run: (args) =>
      call(RPC.fs.mkdir, {
        ref: workWritableRef(args),
        recursive: args.recursive !== false
      })
  },
  {
    name: "fs_rm",
    description: "Remove a path inside the work root (project root is read-only).",
    inputSchema: {
      type: "object",
      required: ["ref"],
      properties: { ref: refSchema(), recursive: { type: "boolean" } }
    },
    run: (args) =>
      call(RPC.fs.rm, {
        ref: workWritableRef(args),
        recursive: args.recursive !== false
      })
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
      call(RPC.work.create, {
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
      call(RPC.work.diff, {
        projectId: stringArg(args, "projectId"),
        runId: stringArg(args, "runId")
      })
  },
  {
    name: "work_cageApply",
    description: "Apply a work run to the project through the seven-gate cage.",
    inputSchema: {
      type: "object",
      required: ["projectId", "runId", "spec", "patch"],
      properties: {
        projectId: { type: "string" },
        runId: { type: "string" },
        spec: { type: "object" },
        patch: { type: "object" }
      }
    },
    run: (args) =>
      call(RPC.work.cageApply, {
        projectId: stringArg(args, "projectId"),
        runId: stringArg(args, "runId"),
        spec: objectArg(args, "spec"),
        patch: objectArg(args, "patch")
      })
  },
  {
    name: "state_undo",
    description: "Undo one checkpoint of the current task.",
    inputSchema: { type: "object", required: ["projectId"], properties: { projectId: { type: "string" } } },
    run: (args) => call(RPC.state.undo, { projectId: stringArg(args, "projectId") })
  },
  {
    name: "state_redo",
    description: "Redo one checkpoint of the current task.",
    inputSchema: { type: "object", required: ["projectId"], properties: { projectId: { type: "string" } } },
    run: (args) => call(RPC.state.redo, { projectId: stringArg(args, "projectId") })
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
  // N3: /mcp authenticates with the dedicated, restricted MCP token. A UI
  // token (full /api/rpc capability) is deliberately not accepted here.
  const expected = ensureMcpToken();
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
