import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import type { ModContext } from "gm-protocol";
import { makeRpcClient, RPC } from "gm-protocol";
import { createApp } from "../src/server";
import { killChildren } from "../src/core";
import { ensureMcpToken, ensureToken } from "../src/token";

export interface RpcEnvelope<T = any> {
  status: number;
  json: { ok: boolean; result?: T; error?: { code: string; message: string } };
}

export interface TestDaemon {
  root: string;
  projectsDir: string;
  port: number;
  /** Full-capability UI token for /api/rpc. */
  token: string;
  /** Restricted agent token for /mcp (audit N3). */
  mcpToken: string;
  rpcRaw<T = any>(method: string, params?: Record<string, unknown>): Promise<RpcEnvelope<T>>;
  rpc<T = any>(method: string, params?: Record<string, unknown>): Promise<T>;
  close(): Promise<void>;
}

function post(
  port: number,
  body: string,
  token?: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(body, "utf8");
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: "/api/rpc",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(data.length),
          ...(token ? { "X-GM-Token": token } : {}),
          ...headers
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode || 0, text: Buffer.concat(chunks).toString("utf8") })
        );
      }
    );
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

export async function startTestDaemon(): Promise<TestDaemon> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-bdd-"));
  const projectsDir = path.join(root, "projects");
  fs.mkdirSync(projectsDir, { recursive: true });
  process.env.GM_PROJECTS_DIR = projectsDir;
  process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../..");
  process.env.GM_ARCH = "v02";

  const server = createApp();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  const token = ensureToken();
  const mcpToken = ensureMcpToken();
  let counter = 0;

  const api: TestDaemon = {
    root,
    projectsDir,
    port,
    token,
    mcpToken,
    async rpcRaw<T = any>(method: string, params: Record<string, unknown> = {}) {
      const res = await post(
        port,
        JSON.stringify({ v: 1, id: `t-${(counter += 1)}`, modId: "test", method, params }),
        token
      );
      let json: RpcEnvelope<T>["json"];
      try {
        json = JSON.parse(res.text);
      } catch {
        json = { ok: false, error: { code: "E_INTERNAL", message: res.text } };
      }
      return { status: res.status, json };
    },
    async rpc<T = any>(method: string, params: Record<string, unknown> = {}) {
      const res = await api.rpcRaw<T>(method, params);
      if (!res.json.ok) {
        const error = new Error(res.json.error?.message ?? "rpc failed") as Error & { code?: string };
        error.code = res.json.error?.code;
        throw error;
      }
      return res.json.result as T;
    },
    async close() {
      killChildren();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      try {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
      } catch {
        // best effort on Windows file locks
      }
    }
  };
  return api;
}

export function makeContext(
  daemon: TestDaemon,
  project: { id: string; name?: string; requirement?: string }
): ModContext {
  return {
    modId: "test",
    protocolVersion: "0.2.0",
    project,
    rpc: makeRpcClient((method, params) =>
      daemon.rpc(method, (params as Record<string, unknown>) ?? {})
    ),
    events: {
      list: () => daemon.rpc(RPC.state.eventsList, { projectId: project.id }),
      subscribe: () => () => undefined
    },
    ui: { mount: () => undefined, toast: () => undefined },
    append: (type, payload = {}) =>
      daemon.rpc(RPC.state.eventsAppend, { projectId: project.id, type, payload }),
    log: () => undefined
  };
}

export function readJson<T = any>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}
