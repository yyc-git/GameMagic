import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import { createApp } from "../../src/server";
import { ensureMcpToken, ensureToken } from "../../src/token";

jest.setTimeout(150000);

const feature = loadFeature(path.join(__dirname, "..", "features", "rpc-security.feature"));

function post(
  port: number,
  body: string,
  headers: Record<string, string>
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(body, "utf8");
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: "/api/rpc",
        headers: { "Content-Type": "application/json", "Content-Length": String(data.length), ...headers }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString("utf8") })
        );
      }
    );
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

function rawRequest(
  targetPort: number,
  options: { method: string; path: string; headers?: Record<string, string>; body?: string }
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: targetPort,
        method: options.method,
        path: options.path,
        headers: options.headers
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString("utf8") })
        );
      }
    );
    req.on("error", reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

let root = "";
let server: http.Server;
let port = 0;
let token = "";
let mcpToken = "";
let last: { status: number; body: string } | null = null;
let multi: Array<{ status: number; body: string }> = [];

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-rpc-security-"));
  process.env.GM_PROJECTS_DIR = path.join(root, "projects");
  process.env.GM_REPO_ROOT = root;
  process.env.GM_ARCH = "v02";
  fs.mkdirSync(process.env.GM_PROJECTS_DIR, { recursive: true });
  const uiDir = path.join(root, "packages", "gm-ui", "dist");
  fs.mkdirSync(uiDir, { recursive: true });
  fs.writeFileSync(
    path.join(uiDir, "index.html"),
    '<!doctype html><html><head><title>t</title></head><body><div id="root"></div></body></html>',
    "utf8"
  );
  server = createApp();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  port = (server.address() as AddressInfo).port;
  token = ensureToken();
  mcpToken = ensureMcpToken();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(root, { recursive: true, force: true });
  delete process.env.GM_PROJECTS_DIR;
  delete process.env.GM_REPO_ROOT;
  delete process.env.GM_ARCH;
});

function body(method: string, params: Record<string, unknown> = {}): string {
  return JSON.stringify({ v: 1, id: "t", modId: "test", method, params });
}

function json(res: { body: string }): any {
  try {
    return JSON.parse(res.body);
  } catch {
    return null;
  }
}

defineFeature(feature, (test) => {
  test("认证失败与外源 Origin 被拒绝", ({ given, when, then }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^不带 token 调用 sys\.health$/, async () => {
      last = await post(port, body("sys.health"), {});
    });

    then(/^无 token 应返回 (\d+) E_UNAUTHORIZED$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
      expect(json(last!).error.code).toBe("E_UNAUTHORIZED");
    });

    when(/^使用错误 token 调用 sys\.health$/, async () => {
      last = await post(port, body("sys.health"), { "X-GM-Token": "nope" });
    });

    then(/^错误 token 应返回 (\d+) E_UNAUTHORIZED$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
      expect(json(last!).error.code).toBe("E_UNAUTHORIZED");
    });

    when(/^使用外源 Origin 调用 sys\.health$/, async () => {
      last = await post(port, body("sys.health"), {
        "X-GM-Token": token,
        Origin: "https://evil.example"
      });
    });

    then(/^外源 Origin 应返回 (\d+) E_FORBIDDEN$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
      expect(json(last!).error.code).toBe("E_FORBIDDEN");
    });

    when(/^使用 evil Host 与 Origin 发起请求$/, async () => {
      last = await rawRequest(port, {
        method: "POST",
        path: "/api/rpc",
        headers: { Origin: "http://evil.com", Host: "evil.com" }
      });
    });

    then(/^evil Host 应返回 (\d+)$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
    });
  });

  test("路径穿越被拒绝", ({ given, when, then }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^用 (\d+) 种越界路径调用 fs\.read$/, async () => {
      const attempts = ["../package.json", "..\\x", "C:\\x", "\\\\server\\share\\x", "/etc/passwd"];
      multi = [];
      for (const rel of attempts) {
        multi.push(
          await post(port, body("fs.read", { ref: { root: "project", projectId: "demo", path: rel } }), {
            "X-GM-Token": token
          })
        );
      }
    });

    then(/^每次都应返回 E_FS_ESCAPE$/, () => {
      expect(multi).toHaveLength(5);
      for (const result of multi) {
        expect(json(result).error.code).toBe("E_FS_ESCAPE");
      }
    });
  });

  test("进程白名单拒绝危险命令与参数", ({ given, when, then }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^用 powershell 与绝对路径 cmd 调用 proc\.exec$/, async () => {
      multi = [];
      for (const cmd of ["powershell", "C:\\Windows\\System32\\cmd.exe"]) {
        multi.push(await post(port, body("proc.exec", { cmd, args: [] }), { "X-GM-Token": token }));
      }
    });

    then(/^powershell 应返回 E_SPAWN_DENIED$/, () => {
      for (const result of multi) {
        expect(json(result).error.code).toBe("E_SPAWN_DENIED");
      }
    });

    when(/^用 node 内联求值参数调用 proc\.exec$/, async () => {
      multi = [];
      for (const args of [
        ["-e", "console.log(1)"],
        ["-p", "1+1"],
        ["--eval", "console.log(1)"],
        ["--input-type=module", "-e", "console.log(1)"]
      ]) {
        multi.push(await post(port, body("proc.exec", { cmd: "node", args }), { "X-GM-Token": token }));
      }
    });

    then(/^内联求值应返回 E_SPAWN_DENIED$/, () => {
      for (const result of multi) {
        expect(json(result).error.code).toBe("E_SPAWN_DENIED");
      }
    });

    when(/^用 node 预加载参数调用 proc\.exec$/, async () => {
      multi = [];
      for (const args of [
        ["-r", "./x.js"],
        ["--require", "./x.js"],
        ["--loader", "./x.mjs"],
        ["--import", "./x.mjs"]
      ]) {
        multi.push(await post(port, body("proc.exec", { cmd: "node", args }), { "X-GM-Token": token }));
      }
    });

    then(/^预加载应返回 E_SPAWN_DENIED$/, () => {
      for (const result of multi) {
        expect(json(result).error.code).toBe("E_SPAWN_DENIED");
      }
    });

    when(/^用 node 非脚本扩展名调用 proc\.exec$/, async () => {
      last = await post(port, body("proc.exec", { cmd: "node", args: ["notes.txt"] }), {
        "X-GM-Token": token
      });
    });

    then(/^非脚本扩展名应返回 E_SPAWN_DENIED$/, () => {
      expect(json(last!).error.code).toBe("E_SPAWN_DENIED");
    });

    when(/^用 node --run 调用 proc\.exec$/, async () => {
      last = await post(port, body("proc.exec", { cmd: "node", args: ["--run", "build"] }), {
        "X-GM-Token": token
      });
    });

    then(/^--run 应返回 E_SPAWN_DENIED$/, () => {
      expect(json(last!).error.code).toBe("E_SPAWN_DENIED");
    });
  });

  test("子进程环境不继承凭据与危险 Node 变量", ({ given, when, then }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^设置凭据变量后运行打印 env 的脚本$/, async () => {
      const script = path.join(root, "print-env.cjs");
      fs.writeFileSync(script, "process.stdout.write(JSON.stringify(process.env));\n", "utf8");
      process.env.GM_TCB_API_KEY = "SECRET_SENTINEL";
      process.env.GM_TEO_CREDENTIALS = "SECRET_SENTINEL_PATH";
      try {
        last = await post(port, body("proc.exec", { cmd: "node", args: [script] }), {
          "X-GM-Token": token
        });
      } finally {
        delete process.env.GM_TCB_API_KEY;
        delete process.env.GM_TEO_CREDENTIALS;
      }
    });

    then(/^输出不应包含凭据$/, () => {
      const result = json(last!);
      expect(result.ok).toBe(true);
      expect(result.result.stdout).not.toContain("SECRET_SENTINEL");
      expect(result.result.stdout).not.toContain("GM_TCB_API_KEY");
    });

    when(/^显式传入 NODE_OPTIONS 与 NODE_PATH 运行脚本$/, async () => {
      const script = path.join(root, "print-node-env.cjs");
      fs.writeFileSync(
        script,
        "process.stdout.write(JSON.stringify({nodeOptions: process.env.NODE_OPTIONS ?? null, nodePath: process.env.NODE_PATH ?? null}));\n",
        "utf8"
      );
      last = await post(
        port,
        body("proc.exec", {
          cmd: "node",
          args: [script],
          env: { NODE_OPTIONS: "-r ./evil.cjs", NODE_PATH: "C:\\evil" }
        }),
        { "X-GM-Token": token }
      );
    });

    then(/^子进程应看到二者为空$/, () => {
      const result = json(last!);
      expect(result.ok).toBe(true);
      const seen = JSON.parse(result.result.stdout);
      expect(seen.nodeOptions).toBeNull();
      expect(seen.nodePath).toBeNull();
    });
  });

  test("MCP token 与 UI token 的写权限差异", ({ given, when, then }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^MCP token 通过 \/api\/rpc 写真实项目$/, async () => {
      last = await post(
        port,
        body("fs.write", {
          ref: { root: "project", projectId: "demo", path: "pwn.txt" },
          content: "should not land"
        }),
        { "X-GM-Token": mcpToken }
      );
    });

    then(/^MCP 写真实项目应返回 E_FORBIDDEN$/, () => {
      expect(json(last!).ok).toBe(false);
      expect(json(last!).error.code).toBe("E_FORBIDDEN");
    });

    when(/^UI token 写真实项目$/, async () => {
      last = await post(
        port,
        body("fs.write", {
          ref: { root: "project", projectId: "demo", path: "ui-ok.txt" },
          content: "ok"
        }),
        { "X-GM-Token": token }
      );
    });

    then(/^UI 写真实项目应成功$/, () => {
      expect(json(last!).ok).toBe(true);
    });

    when(/^MCP token 调用 proc\.exec$/, async () => {
      last = await post(port, body("proc.exec", { cmd: "node", args: ["--version"] }), {
        "X-GM-Token": mcpToken
      });
    });

    then(/^MCP proc\.exec 应返回 E_FORBIDDEN$/, () => {
      expect(json(last!).ok).toBe(false);
      expect(json(last!).error.code).toBe("E_FORBIDDEN");
    });

    when(/^UI token 创建 work 副本后 MCP token 写 work 根$/, async () => {
      const ui = { "X-GM-Token": token };
      await post(port, body("fs.mkdir", { ref: { root: "project", projectId: "demo", path: "." } }), ui);
      await post(port, body("work.create", { projectId: "demo", runId: "mcpwork1" }), ui);
      last = await post(
        port,
        body("fs.write", {
          ref: { root: "work", projectId: "demo", runId: "mcpwork1", path: "w.txt" },
          content: "ok"
        }),
        { "X-GM-Token": mcpToken }
      );
    });

    then(/^MCP 写 work 根应成功$/, () => {
      expect(json(last!).ok).toBe(true);
    });
  });

  test("MCP token 被拒绝所有真实状态/生成/提权写入", ({ given, when, then }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^MCP token 调用一组敏感方法$/, async () => {
      const denied: Array<[string, Record<string, unknown>]> = [
        [RPC.state.restore, { projectId: "demo", seq: 1 }],
        [RPC.state.undo, { projectId: "demo" }],
        [RPC.state.redo, { projectId: "demo" }],
        [RPC.state.taskPut, { projectId: "demo", task: {} }],
        [RPC.state.snapshot, { projectId: "demo" }],
        [RPC.state.eventsAppend, { projectId: "demo", type: "x" }],
        [RPC.state.advance, { projectId: "demo" }],
        [RPC.fs.write, { ref: { root: "project", projectId: "demo", path: "pwn.txt" }, content: "x" }],
        [RPC.fs.mkdir, { ref: { root: "project", projectId: "demo", path: "pwn" } }],
        [RPC.fs.rm, { ref: { root: "project", projectId: "demo", path: "hello.txt" } }],
        [
          RPC.fs.copy,
          {
            from: { root: "project", projectId: "demo", path: "hello.txt" },
            to: { root: "work", projectId: "demo", runId: "m1", path: "stolen.txt" }
          }
        ],
        [RPC.proc.exec, { cmd: "node", args: ["--version"] }],
        [RPC.proc.spawn, { cmd: "node", args: ["--version"] }],
        [RPC.proc.poll, { jobId: "x" }],
        [RPC.proc.kill, { jobId: "x" }],
        [RPC.proc.logs, { jobId: "x" }],
        [RPC.work.discard, { projectId: "demo", runId: "m1" }],
        [RPC.hermes.run, { projectId: "demo", prompt: "x" }],
        [RPC.auth.tcb.status, {}],
        [RPC.auth.tcb.ensure, {}],
        [RPC.sys.agentProvision, {}]
      ];
      multi = [];
      for (const [method, params] of denied) {
        multi.push(await post(port, body(method, params), { "X-GM-Token": mcpToken }));
      }
    });

    then(/^每个方法都应返回 E_FORBIDDEN$/, () => {
      for (const result of multi) {
        const parsed = json(result);
        expect({ ok: parsed.ok, code: parsed.error?.code }).toEqual({ ok: false, code: "E_FORBIDDEN" });
      }
    });
  });

  test("MCP token 保留 work/只读能力（含 cageApply）", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^准备 index\.html、hello\.txt 与两个 work 副本$/, async () => {
      const ui = { "X-GM-Token": token };
      const html = '<!doctype html><html><body><main id="app">hello</main></body></html>\n';
      await post(port, body(RPC.fs.mkdir, { ref: { root: "project", projectId: "demo", path: "." } }), ui);
      await post(
        port,
        body(RPC.fs.write, { ref: { root: "project", projectId: "demo", path: "index.html" }, content: html }),
        ui
      );
      await post(
        port,
        body(RPC.fs.write, { ref: { root: "project", projectId: "demo", path: "hello.txt" }, content: "hi" }),
        ui
      );
      await post(port, body(RPC.work.create, { projectId: "demo", runId: "m1" }), ui);
      await post(port, body(RPC.work.create, { projectId: "demo", runId: "m2" }), ui);
    });

    and(/^MCP token 调用一组允许方法$/, async () => {
      const allowed: Array<[string, Record<string, unknown>]> = [
        [RPC.fs.stat, { ref: { root: "project", projectId: "demo", path: "hello.txt" } }],
        [RPC.fs.list, { ref: { root: "project", projectId: "demo", path: "." } }],
        [RPC.fs.read, { ref: { root: "project", projectId: "demo", path: "hello.txt" } }],
        [RPC.fs.write, { ref: { root: "work", projectId: "demo", runId: "m1", path: "w.txt" }, content: "w" }],
        [RPC.fs.mkdir, { ref: { root: "work", projectId: "demo", runId: "m1", path: "sub" } }],
        [
          RPC.fs.write,
          { ref: { root: "work", projectId: "demo", runId: "m1", path: "sub/x.txt" }, content: "x" }
        ],
        [
          RPC.fs.copy,
          {
            from: { root: "work", projectId: "demo", runId: "m1", path: "sub" },
            to: { root: "work", projectId: "demo", runId: "m1", path: "sub2" }
          }
        ],
        [RPC.fs.rm, { ref: { root: "work", projectId: "demo", runId: "m1", path: "w.txt" } }],
        [RPC.work.create, { projectId: "demo", runId: "m3" }],
        [RPC.work.diff, { projectId: "demo", runId: "m1" }],
        [RPC.work.list, { projectId: "demo" }],
        [RPC.state.checkpoints, { projectId: "demo" }],
        [RPC.state.taskGet, { projectId: "demo" }],
        [RPC.state.eventsList, { projectId: "demo" }],
        [RPC.hermes.status, {}],
        [RPC.sys.health, {}],
        [RPC.sys.describe, {}],
        [
          RPC.work.cageApply,
          {
            projectId: "demo",
            runId: "m2",
            spec: {
              scope: ["index.html"],
              mechanismPaths: [],
              dependenciesLocked: true,
              runtime: { path: "index.html", selector: "#app" }
            },
            patch: {
              files: [
                {
                  path: "index.html",
                  content: '<!doctype html><html><body><main id="app">world</main></body></html>\n'
                }
              ]
            }
          }
        ]
      ];
      multi = [];
      for (const [method, params] of allowed) {
        multi.push(await post(port, body(method, params), { "X-GM-Token": mcpToken }));
      }
    });

    then(/^每个方法都应成功$/, () => {
      for (const result of multi) {
        const parsed = json(result);
        expect({ ok: parsed.ok, code: parsed.error?.code }).toEqual({ ok: true, code: undefined });
      }
    });
  });

  test("请求体校验", ({ given, when, then }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^fs\.write 传入非字符串 content$/, async () => {
      last = await post(
        port,
        body("fs.write", {
          ref: { root: "project", projectId: "demo", path: "x.txt" },
          content: { not: "a string" }
        }),
        { "X-GM-Token": token }
      );
    });

    then(/^非字符串 content 应返回 E_BAD_REQUEST$/, () => {
      expect(json(last!).error.code).toBe("E_BAD_REQUEST");
    });

    when(/^fs\.copy 传入字符串 from$/, async () => {
      last = await post(
        port,
        body("fs.copy", {
          from: "project:demo",
          to: { root: "project", projectId: "demo", path: "dst" }
        }),
        { "X-GM-Token": token }
      );
    });

    then(/^字符串 from 应返回 E_BAD_REQUEST$/, () => {
      expect(json(last!).error.code).toBe("E_BAD_REQUEST");
    });

    when(/^state\.restore 传入非数字 seq$/, async () => {
      last = await post(port, body("state.restore", { projectId: "demo", seq: "not-a-number" }), {
        "X-GM-Token": token
      });
    });

    then(/^非数字 seq 应返回 E_BAD_REQUEST$/, () => {
      expect(json(last!).error.code).toBe("E_BAD_REQUEST");
    });
  });

  test("session/token 端点与源码门禁", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^MCP token 请求 \/api\/session$/, async () => {
      last = await rawRequest(port, {
        method: "POST",
        path: "/api/session",
        headers: { "X-GM-Token": mcpToken, "Content-Type": "application/json" },
        body: "{}"
      });
    });

    then(/^\/api\/session 应返回 (\d+) 且不泄露 UI token$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
      expect(last?.body).not.toContain(token);
      expect(JSON.parse(last!.body).token).toBeUndefined();
    });

    when(/^任意方法请求 \/api\/session$/, async () => {
      const withToken = await rawRequest(port, {
        method: "GET",
        path: "/api/session",
        headers: { "X-GM-Token": mcpToken }
      });
      const bare = await rawRequest(port, { method: "GET", path: "/api/session" });
      multi = [withToken, bare];
    });

    then(/^任意方法 \/api\/session 应返回 (\d+)$/, (status: string) => {
      for (const result of multi) {
        expect(result.status).toBe(Number(status));
      }
    });

    when(/^请求首页$/, async () => {
      last = await rawRequest(port, { method: "GET", path: "/" });
    });

    then(/^页面应携带 UI token 且可用于 RPC$/, async () => {
      expect(last?.status).toBe(200);
      const match = /window\.__GM_TOKEN__\s*=\s*"([^"]+)"/.exec(last!.body);
      expect(match).toBeTruthy();
      const pageToken = match ? match[1] : "";
      expect(pageToken).toBe(token);
      expect(last!.body).toContain("window.__GM_PROTOCOL_VERSION__");
      const res = await post(port, body("sys.health"), { "X-GM-Token": pageToken });
      expect(json(res).ok).toBe(true);
    });

    when(/^不带 token 请求 \/api\/stream$/, async () => {
      last = await rawRequest(port, { method: "GET", path: "/api/stream" });
    });

    then(/^\/api\/stream 应返回 (\d+)$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
    });

    and(/^daemon 源码不应包含 shell:true$/, () => {
      const dir = path.join(__dirname, "..", "..", "src");
      const stack = [dir];
      const hits: string[] = [];
      while (stack.length) {
        const current = stack.pop() as string;
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (entry.name.endsWith(".ts")) {
            const text = fs.readFileSync(full, "utf8");
            if (/shell\s*:\s*true/.exec(text)) {
              hits.push(full);
            }
          }
        }
      }
      expect(hits).toEqual([]);
    });
  });
});
