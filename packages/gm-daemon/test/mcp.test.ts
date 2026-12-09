import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { RPC } from "gm-protocol";
import { startTestDaemon, type TestDaemon } from "./helpers";

let api: TestDaemon | null = null;

interface McpResponse {
  status: number;
  json: any;
}

function postMcp(port: number, body: unknown, token?: string): Promise<McpResponse> {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body), "utf8");
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: "/mcp",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(data.length),
          ...(token ? { "X-GM-Token": token } : {})
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json: any = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = { raw: text };
          }
          resolve({ status: res.statusCode || 0, json });
        });
      }
    );
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
});

describe("MCP streamable HTTP", () => {
  test("initialize / tools/list / tools/call fs_read and escape rejection", async () => {
    api = await startTestDaemon();
    const token = api.mcpToken;

    const init = await postMcp(
      api.port,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "curl", version: "0" }
        }
      },
      token
    );
    expect(init.status).toBe(200);
    expect(init.json.result.serverInfo.name).toBe("gamemagic");
    expect(init.json.result.capabilities.tools).toBeTruthy();

    const list = await postMcp(api.port, { jsonrpc: "2.0", id: 2, method: "tools/list" }, token);
    expect(list.status).toBe(200);
    const names: string[] = list.json.result.tools.map((tool: { name: string }) => tool.name);
    expect(names.length).toBeGreaterThanOrEqual(8);
    for (const expected of [
      "fs_read",
      "fs_list",
      "fs_write",
      "fs_mkdir",
      "fs_rm",
      "work_create",
      "work_diff",
      "work_cageApply"
    ]) {
      expect(names).toContain(expected);
    }
    // Business flows, the unguarded apply path, and state mutations (which can
    // restore real project files) must not be exposed as MCP tools (audit
    // #1/#3, N3b).
    for (const forbidden of [
      "deploy_run",
      "game_run",
      "game_stop",
      "work_apply",
      "state_undo",
      "state_redo"
    ]) {
      expect(names).not.toContain(forbidden);
    }

    await api.rpc(RPC.fs.write, {
      ref: { root: "project", projectId: "demo", path: "notes/a.txt" },
      content: "hello"
    });

    const read = await postMcp(
      api.port,
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "fs_read",
          arguments: { ref: { root: "project", projectId: "demo", path: "notes/a.txt" } }
        }
      },
      token
    );
    expect(read.status).toBe(200);
    expect(read.json.result.isError).toBe(false);
    const payload = JSON.parse(read.json.result.content[0].text);
    expect(payload.content).toBe("hello");

    const escape = await postMcp(
      api.port,
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "fs_read",
          arguments: {
            ref: { root: "project", projectId: "demo", path: "../../etc/passwd" }
          }
        }
      },
      token
    );
    expect(escape.json.error).toBeTruthy();
    expect(escape.json.error.data.code).toBe("E_FS_ESCAPE");

    // MCP may never write the real project root.
    const forbiddenWrite = await postMcp(
      api.port,
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "fs_write",
          arguments: {
            ref: { root: "project", projectId: "demo", path: "pwn.txt" },
            content: "should not land"
          }
        }
      },
      token
    );
    expect(forbiddenWrite.json.error).toBeTruthy();
    expect(forbiddenWrite.json.error.data.code).toBe("E_FORBIDDEN");
    expect(fs.existsSync(path.join(api.projectsDir, "demo", "pwn.txt"))).toBe(false);

    // The unguarded apply tool is gone; only the cage variant remains.
    const oldApply = await postMcp(
      api.port,
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "work_apply", arguments: { projectId: "demo", runId: "r1" } }
      },
      token
    );
    expect(oldApply.json.error).toBeTruthy();
    expect(oldApply.json.error.code).toBe(-32602);
  });

  test("missing token is rejected", async () => {
    api = await startTestDaemon();
    const res = await postMcp(api.port, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(res.status).toBe(401);
  });
});
