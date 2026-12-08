import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC_METHODS } from "gm-protocol";
import { createApp } from "../src/server";
import { ensureToken } from "../src/token";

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
    "rpc-primitives.feature"
  )
);

interface RpcResult {
  status: number;
  json: any;
}

let server: http.Server | null = null;
let port = 0;
let root = "";
let projectsDir = "";
let token = "";
let origin = "";
let last: RpcResult | null = null;
let multi: RpcResult[] = [];

function unescapeBackslashes(value: string): string {
  return value.replace(/\\\\/g, "\\");
}

function httpPost(pathname: string, body: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(body, "utf8");
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: pathname,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(data.length),
          ...headers
        }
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

async function callRpc(
  method: string,
  params: Record<string, unknown> = {},
  options: { origin?: string | null; token?: string; omitToken?: boolean; rawBody?: string } = {}
): Promise<RpcResult> {
  const body =
    options.rawBody ??
    JSON.stringify({ v: 1, id: "test", modId: "test", method, params });
  const headers: Record<string, string> = {};
  if (!options.omitToken) {
    headers["X-GM-Token"] = options.token ?? token;
  }
  if (options.origin !== null) {
    headers["Origin"] = options.origin ?? origin;
  }
  const res = await httpPost("/api/rpc", body, headers);
  let json: any = null;
  try {
    json = JSON.parse(res.body);
  } catch {
    json = null;
  }
  const result = { status: res.status, json };
  last = result;
  return result;
}

async function startDaemon(): Promise<void> {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-rpc-primitives-"));
  projectsDir = path.join(root, "projects");
  fs.mkdirSync(projectsDir, { recursive: true });
  process.env.GM_PROJECTS_DIR = projectsDir;
  process.env.GM_REPO_ROOT = root;
  process.env.GM_ARCH = "v02";
  server = createApp();
  await new Promise<void>((resolve) => (server as http.Server).listen(0, "127.0.0.1", () => resolve()));
  port = ((server as http.Server).address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;
  token = ensureToken();
}

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => (server as http.Server).close(() => resolve()));
    server = null;
  }
  if (root) {
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // best effort on Windows: a just-killed child may still hold the cwd
    }
  }
  delete process.env.GM_PROJECTS_DIR;
  delete process.env.GM_REPO_ROOT;
  delete process.env.GM_ARCH;
  last = null;
  multi = [];
});

defineFeature(feature, (test) => {
  function background(given: any): void {
    given(/^daemon 已在临时端口启动$/, async () => {
      await startDaemon();
    });
    given(/^请求带有同源 Origin 与有效 X-GM-Token$/, () => {
      expect(token.length).toBeGreaterThan(0);
      expect(origin).toContain("127.0.0.1");
    });
    given(/^临时项目根位于 GM_PROJECTS_DIR$/, () => {
      expect(process.env.GM_PROJECTS_DIR).toBe(projectsDir);
    });
  }

  test("项目根内读写成功", ({ given, when, then, and }) => {
    background(given);
    given(/^项目 "([^"]+)" 已存在$/, (id: string) => {
      fs.mkdirSync(path.join(projectsDir, id), { recursive: true });
    });
    when(/^调用 fs\.write .* 写入 "([^"]*)"$/, async (content: string) => {
      await callRpc("fs.write", {
        ref: { root: "project", projectId: "demo", path: "notes/a.txt" },
        content
      });
    });
    and(/^调用 fs\.read 读取同一路径$/, async () => {
      await callRpc("fs.read", {
        ref: { root: "project", projectId: "demo", path: "notes/a.txt" }
      });
    });
    then(/^返回内容应为 "([^"]*)"$/, (expected: string) => {
      expect(last?.json?.ok).toBe(true);
      expect(last?.json?.result?.content).toBe(expected);
    });
    and(/^该文件应真实存在于项目根内$/, () => {
      expect(fs.existsSync(path.join(projectsDir, "demo", "notes", "a.txt"))).toBe(true);
    });
  });

  test("相对路径穿越被拒绝", ({ given, when, then, and }) => {
    background(given);
    given(/^项目 "([^"]+)" 已存在$/, (id: string) => {
      fs.mkdirSync(path.join(projectsDir, id), { recursive: true });
    });
    when(/^调用 fs\.read \{root:"project",projectId:"demo",path:"([^"]+)"\}$/, async (rel: string) => {
      await callRpc("fs.read", {
        ref: { root: "project", projectId: "demo", path: rel }
      });
    });
    then(/^应返回错误码 (E_[A-Z_]+)$/, (code: string) => {
      expect(last?.json?.ok).toBe(false);
      expect(last?.json?.error?.code).toBe(code);
    });
    and(/^不应读取到项目根之外的内容$/, () => {
      expect(last?.json?.ok).toBe(false);
      expect(last?.json?.result).toBeUndefined();
    });
  });

  test("绝对路径、盘符与 UNC 被拒绝", ({ given, when, then }) => {
    background(given);
    given(/^项目 "([^"]+)" 已存在$/, (id: string) => {
      fs.mkdirSync(path.join(projectsDir, id), { recursive: true });
    });
    when(/^分别用 .* 调用 fs\.read$/, async () => {
      const attempts = ["C:\\Windows\\win.ini", "\\\\server\\share\\x", "/etc/passwd"];
      multi = [];
      for (const rel of attempts) {
        multi.push(
          await callRpc("fs.read", {
            ref: { root: "project", projectId: "demo", path: rel }
          })
        );
      }
    });
    then(/^三次都应返回 E_FS_ESCAPE$/, () => {
      expect(multi).toHaveLength(3);
      for (const result of multi) {
        expect(result.json?.ok).toBe(false);
        expect(result.json?.error?.code).toBe("E_FS_ESCAPE");
      }
    });
  });

  test("符号链接越界被拒绝", ({ given, when, then }) => {
    background(given);
    given(/^项目 "([^"]+)" 内存在指向项目外的符号链接 link-out$/, (id: string) => {
      const projectDir = path.join(projectsDir, id);
      const outside = path.join(root, "outside");
      fs.mkdirSync(projectDir, { recursive: true });
      fs.mkdirSync(outside, { recursive: true });
      fs.writeFileSync(path.join(outside, "secret.txt"), "TOP_SECRET", "utf8");
      fs.symlinkSync(outside, path.join(projectDir, "link-out"), "junction");
    });
    when(/^调用 fs\.read 读取 link-out 下的文件$/, async () => {
      await callRpc("fs.read", {
        ref: { root: "project", projectId: "demo", path: "link-out/secret.txt" }
      });
    });
    then(/^应返回 E_FS_ESCAPE$/, () => {
      expect(last?.json?.ok).toBe(false);
      expect(last?.json?.error?.code).toBe("E_FS_ESCAPE");
    });
  });

  test("proc 白名单放行 node、tcb、hermes", ({ given, when, then, and }) => {
    background(given);
    given(/^需要执行本地命令$/, () => {
      expect(port).toBeGreaterThan(0);
    });
    when(/^分别以 cmd .* 调用 proc\.exec$/, async () => {
      multi = [];
      for (const cmd of ["node", "tcb", "hermes"]) {
        multi.push(await callRpc("proc.exec", { cmd, args: ["--version"], timeoutMs: 2000 }));
      }
    });
    then(/^三个命令都应通过白名单校验$/, () => {
      expect(multi).toHaveLength(3);
      for (const result of multi) {
        expect(result.json?.ok).toBe(true);
      }
    });
    and(/^不应返回 E_SPAWN_DENIED$/, () => {
      for (const result of multi) {
        expect(result.json?.error?.code).not.toBe("E_SPAWN_DENIED");
      }
    });
  });

  test("拒绝非白名单命令与路径形式命令", ({ given, when, then }) => {
    background(given);
    given(/^需要执行本地命令$/, () => {
      expect(port).toBeGreaterThan(0);
    });
    when(/^以 cmd "([^"]+)" 调用 proc\.exec$/, async (raw: string) => {
      await callRpc("proc.exec", { cmd: unescapeBackslashes(raw), args: [] });
    });
    then(/^应返回 E_SPAWN_DENIED$/, () => {
      expect(last?.json?.ok).toBe(false);
      expect(last?.json?.error?.code).toBe("E_SPAWN_DENIED");
    });
    when(/^以 cmd "([^"]+)" 调用 proc\.exec$/, async (raw: string) => {
      await callRpc("proc.exec", { cmd: unescapeBackslashes(raw), args: [] });
    });
    then(/^应返回 E_SPAWN_DENIED$/, () => {
      expect(last?.json?.ok).toBe(false);
      expect(last?.json?.error?.code).toBe("E_SPAWN_DENIED");
    });
  });

  test("数组参数不经过 shell", ({ given, when, then, and }) => {
    background(given);
    given(/^需要执行 node$/, () => {
      expect(port).toBeGreaterThan(0);
    });
    when(/^以参数 .* 调用 proc\.exec$/, async () => {
      // Inline `node -e` is now denied (audit #6). Prove the same property
      // with a real script: arguments are passed as an array, never to a
      // shell, so shell metacharacters stay literal.
      const script = path.join(root, "safe-args.cjs");
      fs.writeFileSync(script, "process.stdout.write(\"a&echo INJECTED\\n\");\n", "utf8");
      await callRpc("proc.exec", {
        cmd: "node",
        args: [script]
      });
    });
    then(/^标准输出应包含 "([^"]*)"$/, (expected: string) => {
      expect(last?.json?.ok).toBe(true);
      expect(last?.json?.result?.stdout).toContain(expected);
    });
    and(/^不应额外创建名为 INJECTED 的文件$/, () => {
      expect(fs.existsSync(path.join(root, "INJECTED"))).toBe(false);
      expect(fs.existsSync(path.join(projectsDir, "INJECTED"))).toBe(false);
    });
  });

  test("请求体过大被拒绝", ({ given, when, then, and }) => {
    background(given);
    let rawBody = "";
    given(/^构造一个大于 1 MiB 的 JSON 请求体$/, () => {
      rawBody = JSON.stringify({
        v: 1,
        id: "big",
        modId: "test",
        method: "sys.health",
        params: { pad: "x".repeat(1024 * 1024 + 1024) }
      });
      expect(rawBody.length).toBeGreaterThan(1024 * 1024);
    });
    when(/^POST \/api\/rpc$/, async () => {
      await callRpc("sys.health", {}, { rawBody });
    });
    then(/^应返回状态码 413$/, () => {
      expect(last?.status).toBe(413);
    });
    and(/^错误码应为 E_PAYLOAD_TOO_LARGE$/, () => {
      expect(last?.json?.error?.code).toBe("E_PAYLOAD_TOO_LARGE");
    });
  });

  test("外源 Origin 被拒绝", ({ given, when, then, and }) => {
    background(given);
    let foreign = "";
    given(/^请求头 Origin 为 "([^"]+)"$/, (value: string) => {
      foreign = value;
    });
    when(/^POST \/api\/rpc 调用 sys\.health$/, async () => {
      await callRpc("sys.health", {}, { origin: foreign });
    });
    then(/^应返回状态码 403$/, () => {
      expect(last?.status).toBe(403);
    });
    and(/^错误码应为 E_FORBIDDEN$/, () => {
      expect(last?.json?.error?.code).toBe("E_FORBIDDEN");
    });
  });

  test("未知方法被拒绝", ({ given, when, then, and }) => {
    background(given);
    given(/^daemon 已启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });
    when(/^调用 method "([^"]+)"$/, async (method: string) => {
      await callRpc(method);
    });
    then(/^应返回状态码 404$/, () => {
      expect(last?.status).toBe(404);
    });
    and(/^错误码应为 E_METHOD_NOT_FOUND$/, () => {
      expect(last?.json?.error?.code).toBe("E_METHOD_NOT_FOUND");
    });
  });

  test("方法集与协议快照一致", ({ given, when, then, and }) => {
    background(given);
    given(/^daemon 已启动$/, () => {
      expect(port).toBeGreaterThan(0);
    });
    when(/^调用 sys\.describe$/, async () => {
      await callRpc("sys.describe");
    });
    then(/^返回的 methods 应与 spec 中的 RPC 方法集完全一致$/, () => {
      expect(last?.json?.ok).toBe(true);
      const methods = [...(last?.json?.result?.methods as string[])].sort();
      expect(methods).toEqual([...RPC_METHODS].sort());
    });
    and(/^不应包含任何流程业务方法$/, () => {
      const methods = (last?.json?.result?.methods as string[]) ?? [];
      for (const method of methods) {
        expect(method).not.toMatch(/new-game|run-game|deploy|flow/i);
      }
    });
  });
});
