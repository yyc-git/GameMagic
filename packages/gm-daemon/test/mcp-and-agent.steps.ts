import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import { detectAgent, MIN_HERMES_VERSION, versionAtLeast } from "../../gm-agent/src/index";
import { startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(
  path.join(
    __dirname,
    "..",
    "..",
    "..",
    "笔记",
    "项目文档",
    "changes",
    "2026-12-08-v02-arch",
    "specs",
    "mcp-and-agent.feature"
  )
);

interface RawResponse {
  status: number;
  text: string;
  json: any;
}

function request(
  port: number,
  method: string,
  pathname: string,
  token?: string,
  body?: unknown
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body), "utf8");
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path: pathname,
        headers: {
          ...(data
            ? { "Content-Type": "application/json", "Content-Length": String(data.length) }
            : {}),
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
            json = null;
          }
          resolve({ status: res.statusCode || 0, text, json });
        });
      }
    );
    req.on("error", reject);
    if (data) {
      req.write(data);
    }
    req.end();
  });
}

function mcp(port: number, body: unknown, token: string): Promise<RawResponse> {
  return request(port, "POST", "/mcp", token, body);
}

let api: TestDaemon | null = null;
let stubDir = "";
const saved: Record<string, string | undefined> = {};

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
  if (stubDir) {
    fs.rmSync(stubDir, { recursive: true, force: true });
    stubDir = "";
  }
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

function background(given: any): void {
  given(/^daemon 已在临时端口启动$/, async () => {
    api = await startTestDaemon();
  });
}

defineFeature(feature, (test) => {
  test("MCP 与 RPC 共用原语但使用独立受限令牌", ({ given, when, then, and }) => {
    background(given);
    let status = 0;
    let payload: any = null;

    given(/^持有 MCP 受限令牌且项目内已有一个文件$/, async () => {
      expect(api!.mcpToken).not.toBe(api!.token);
      await api!.rpc(RPC.fs.write, {
        ref: { root: "project", projectId: "demo", path: "notes/a.txt" },
        content: "hello"
      });
    });

    when(/^通过 \/mcp 调用 fs_read 读取该文件$/, async () => {
      const res = await mcp(
        api!.port,
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "fs_read",
            arguments: { ref: { root: "project", projectId: "demo", path: "notes/a.txt" } }
          }
        },
        api!.mcpToken
      );
      status = res.status;
      payload = res.json;
    });

    then(/^MCP 调用应成功并返回文件内容$/, () => {
      expect(status).toBe(200);
      expect(payload.result.isError).toBe(false);
      expect(JSON.parse(payload.result.content[0].text).content).toBe("hello");
    });

    and(/^MCP 令牌不得通过 \/api\/session 换取 UI 全能力令牌$/, async () => {
      const res = await request(api!.port, "POST", "/api/session", api!.mcpToken, {});
      expect(res.status).toBe(404);
      expect(res.text).not.toContain(api!.token);
      expect(res.json?.token).toBeUndefined();
    });
  });

  test("MCP 工具集是 fail-closed 显式白名单", ({ given, when, then, and }) => {
    background(given);
    let names: string[] = [];
    let callError: any = null;

    given(/^持有 MCP 受限令牌$/, () => {
      expect(api!.mcpToken.length).toBeGreaterThan(0);
    });

    when(/^MCP 客户端请求 tools\/list$/, async () => {
      const res = await mcp(api!.port, { jsonrpc: "2.0", id: 2, method: "tools/list" }, api!.mcpToken);
      names = res.json.result.tools.map((tool: { name: string }) => tool.name);
    });

    then(
      /^工具列表不应包含 work_apply、state_undo、state_redo、deploy_run、game_run$/,
      () => {
        for (const forbidden of [
          "work_apply",
          "state_undo",
          "state_redo",
          "deploy_run",
          "game_run"
        ]) {
          expect(names).not.toContain(forbidden);
        }
        expect(names).toContain("work_cageApply");
      }
    );

    and(/^调用未列出的 work_apply 应返回未知 tool 错误$/, async () => {
      const res = await mcp(
        api!.port,
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "work_apply", arguments: { projectId: "demo", runId: "r1" } }
        },
        api!.mcpToken
      );
      callError = res.json.error;
      expect(callError.code).toBe(-32602);
    });
  });

  test("/api/session 恒 404 且令牌只从同源首页注入", ({ given, when, then, and }) => {
    background(given);
    let postStatus = 0;
    let getStatus = 0;
    let page = "";

    given(/^daemon 提供了同源首页$/, () => {
      expect(api!.port).toBeGreaterThan(0);
    });

    when(/^用任意方法请求 \/api\/session 且随后 GET \/$/, async () => {
      const posted = await request(api!.port, "POST", "/api/session", api!.mcpToken, {});
      const got = await request(api!.port, "GET", "/api/session");
      postStatus = posted.status;
      getStatus = got.status;
      const home = await request(api!.port, "GET", "/");
      page = home.text;
    });

    then(/^\/api\/session 应返回状态码 (\d+)$/, (code: string) => {
      expect(postStatus).toBe(Number(code));
      expect(getStatus).toBe(Number(code));
    });

    and(/^首页 HTML 应注入 window\.__GM_TOKEN__ 且与 UI 令牌一致$/, () => {
      const match = /window\.__GM_TOKEN__\s*=\s*"([^"]+)"/.exec(page);
      expect(match).toBeTruthy();
      expect(match ? match[1] : "").toBe(api!.token);
    });
  });

  test("agent 探测顺序与版本门槛", ({ given, when, then }) => {
    background(given);
    let status: ReturnType<typeof detectAgent> | null = null;

    given(/^一个低于最低版本的 hermes 入口$/, () => {
      saved.GM_HERMES_ENTRY = process.env.GM_HERMES_ENTRY;
      stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-agent-bdd-"));
      const entry = path.join(stubDir, "hermes.cjs");
      fs.writeFileSync(entry, "console.log('hermes 0.0.1');\n", "utf8");
      process.env.GM_HERMES_ENTRY = entry;
      expect(versionAtLeast("0.0.1", MIN_HERMES_VERSION)).toBe(false);
    });

    when(/^调用 detectAgent 探测$/, () => {
      status = detectAgent();
    });

    then(/^应报告 available 为 false 且 needDownload 为 true$/, () => {
      expect(status!.available).toBe(false);
      expect(status!.needDownload).toBe(true);
      expect(status!.version).toBe("0.0.1");
    });
  });
});
