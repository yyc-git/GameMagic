import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import { startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "mcp.feature"));

interface McpResponse {
  status: number;
  json: any;
}

let api: TestDaemon | null = null;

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

defineFeature(feature, (test) => {
  test("初始化 / 列出工具 / 调用 fs_read 与越界拒绝", ({ given, when, then, and }) => {
    let init: McpResponse;
    let list: McpResponse;
    let read: McpResponse;
    let escape: McpResponse;
    let forbiddenWrite: McpResponse;
    let oldApply: McpResponse;
    let token = "";

    given(/^daemon 已在临时端口启动并带 MCP token$/, async () => {
      api = await startTestDaemon();
      token = api.mcpToken;
      expect(token.length).toBeGreaterThan(0);
    });

    when(/^POST \/mcp initialize$/, async () => {
      init = await postMcp(
        api!.port,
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
    });

    then(/^返回 serverInfo\.name "([^"]+)" 且具备 tools 能力$/, (name: string) => {
      expect(init.status).toBe(200);
      expect(init.json.result.serverInfo.name).toBe(name);
      expect(init.json.result.capabilities.tools).toBeTruthy();
    });

    when(/^POST \/mcp tools\/list$/, async () => {
      list = await postMcp(api!.port, { jsonrpc: "2.0", id: 2, method: "tools/list" }, token);
    });

    then(/^应暴露 fs_\* 与 work_\* 工具且不含危险工具$/, () => {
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
    });

    when(/^通过 RPC 写入 notes\/a\.txt 内容 "([^"]+)"$/, async (content: string) => {
      await api!.rpc(RPC.fs.write, {
        ref: { root: "project", projectId: "demo", path: "notes/a.txt" },
        content
      });
    });

    and(/^通过 MCP tools\/call fs_read 读取同一路径$/, async () => {
      read = await postMcp(
        api!.port,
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
    });

    then(/^返回内容应为 "([^"]+)"$/, (content: string) => {
      expect(read.status).toBe(200);
      expect(read.json.result.isError).toBe(false);
      const payload = JSON.parse(read.json.result.content[0].text);
      expect(payload.content).toBe(content);
    });

    when(/^通过 MCP tools\/call fs_read 读取 "([^"]+)"$/, async (rel: string) => {
      escape = await postMcp(
        api!.port,
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "fs_read",
            arguments: { ref: { root: "project", projectId: "demo", path: rel } }
          }
        },
        token
      );
    });

    then(/^应返回 (E_[A-Z_]+)$/, (code: string) => {
      expect(escape.json.error).toBeTruthy();
      expect(escape.json.error.data.code).toBe(code);
    });

    when(/^通过 MCP tools\/call fs_write 写真实项目根$/, async () => {
      forbiddenWrite = await postMcp(
        api!.port,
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
    });

    then(/^应返回 (E_[A-Z_]+) 且真实项目无 pwn\.txt$/, (code: string) => {
      expect(forbiddenWrite.json.error).toBeTruthy();
      expect(forbiddenWrite.json.error.data.code).toBe(code);
      expect(fs.existsSync(path.join(api!.projectsDir, "demo", "pwn.txt"))).toBe(false);
    });

    when(/^通过 MCP tools\/call work_apply$/, async () => {
      oldApply = await postMcp(
        api!.port,
        {
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: { name: "work_apply", arguments: { projectId: "demo", runId: "r1" } }
        },
        token
      );
    });

    then(/^应返回 JSON-RPC 错误 (-?\d+)$/, (code: string) => {
      expect(oldApply.json.error).toBeTruthy();
      expect(oldApply.json.error.code).toBe(Number(code));
    });
  });

  test("缺少 token 被拒绝", ({ given, when, then }) => {
    let res: McpResponse;

    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });

    when(/^不带 token POST \/mcp tools\/list$/, async () => {
      res = await postMcp(api!.port, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    });

    then(/^应返回 (\d+)$/, (status: string) => {
      expect(res.status).toBe(Number(status));
    });
  });
});
