import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { RPC } from "gm-protocol";
import { createApp } from "../src/server";
import { ensureMcpToken, ensureToken } from "../src/token";

jest.setTimeout(150000);

function post(port: number, body: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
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
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
  }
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

describe("rpc auth and spawn guards", () => {
  let root = "";
  let server: http.Server;
  let port = 0;
  let token = "";
  let mcpToken = "";

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-rpc-security-"));
    process.env.GM_PROJECTS_DIR = path.join(root, "projects");
    process.env.GM_REPO_ROOT = root;
    process.env.GM_ARCH = "v02";
    fs.mkdirSync(process.env.GM_PROJECTS_DIR, { recursive: true });
    // N3a: the token now ships inside the daemon-served index.html.
    const uiDir = path.join(root, "packages", "gm-ui", "dist");
    fs.mkdirSync(uiDir, { recursive: true });
    fs.writeFileSync(
      path.join(uiDir, "index.html"),
      "<!doctype html><html><head><title>t</title></head><body><div id=\"root\"></div></body></html>",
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

  test("missing token returns 401 E_UNAUTHORIZED", async () => {
    const res = await post(port, body("sys.health"), {});
    expect(res.status).toBe(401);
    expect(JSON.parse(res.body).error.code).toBe("E_UNAUTHORIZED");
  });

  test("wrong token returns 401 E_UNAUTHORIZED", async () => {
    const res = await post(port, body("sys.health"), { "X-GM-Token": "nope" });
    expect(res.status).toBe(401);
    expect(JSON.parse(res.body).error.code).toBe("E_UNAUTHORIZED");
  });

  test("third-party origin returns 403 E_FORBIDDEN", async () => {
    const res = await post(port, body("sys.health"), {
      "X-GM-Token": token,
      Origin: "https://evil.example"
    });
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe("E_FORBIDDEN");
  });

  test.each([
    "../package.json",
    "..\\x",
    "C:\\x",
    "\\\\server\\share\\x",
    "/etc/passwd"
  ])("fs.read %s is rejected with E_FS_ESCAPE", async (rel) => {
    const res = await post(
      port,
      body("fs.read", { ref: { root: "project", projectId: "demo", path: rel } }),
      { "X-GM-Token": token }
    );
    expect(JSON.parse(res.body).error.code).toBe("E_FS_ESCAPE");
  });

  test("proc.exec rejects powershell and path-form commands", async () => {
    for (const cmd of ["powershell", "C:\\Windows\\System32\\cmd.exe"]) {
      const res = await post(port, body("proc.exec", { cmd, args: [] }), {
        "X-GM-Token": token
      });
      expect(JSON.parse(res.body).error.code).toBe("E_SPAWN_DENIED");
    }
  });

  test("proc.exec rejects node inline evaluation flags (#6)", async () => {
    for (const args of [
      ["-e", "console.log(1)"],
      ["-p", "1+1"],
      ["--eval", "console.log(1)"],
      ["--input-type=module", "-e", "console.log(1)"]
    ]) {
      const res = await post(port, body("proc.exec", { cmd: "node", args }), {
        "X-GM-Token": token
      });
      expect(JSON.parse(res.body).error.code).toBe("E_SPAWN_DENIED");
    }
  });

  test("credentials are stripped from child process env (#5)", async () => {
    const script = path.join(root, "print-env.cjs");
    fs.writeFileSync(
      script,
      "process.stdout.write(JSON.stringify(process.env));\n",
      "utf8"
    );
    process.env.GM_TCB_API_KEY = "SECRET_SENTINEL";
    process.env.GM_TEO_CREDENTIALS = "SECRET_SENTINEL_PATH";
    try {
      const res = await post(port, body("proc.exec", { cmd: "node", args: [script] }), {
        "X-GM-Token": token
      });
      const json = JSON.parse(res.body);
      expect(json.ok).toBe(true);
      expect(json.result.stdout).not.toContain("SECRET_SENTINEL");
      expect(json.result.stdout).not.toContain("GM_TCB_API_KEY");
    } finally {
      delete process.env.GM_TCB_API_KEY;
      delete process.env.GM_TEO_CREDENTIALS;
    }
  });

  test("N3: MCP token cannot write the real project via /api/rpc", async () => {
    const res = await post(
      port,
      body("fs.write", {
        ref: { root: "project", projectId: "demo", path: "pwn.txt" },
        content: "should not land"
      }),
      { "X-GM-Token": mcpToken }
    );
    expect(JSON.parse(res.body).ok).toBe(false);
    expect(JSON.parse(res.body).error.code).toBe("E_FORBIDDEN");
  });

  test("N3: UI token may write the real project", async () => {
    const res = await post(
      port,
      body("fs.write", {
        ref: { root: "project", projectId: "demo", path: "ui-ok.txt" },
        content: "ok"
      }),
      { "X-GM-Token": token }
    );
    expect(JSON.parse(res.body).ok).toBe(true);
  });

  test("N3: MCP token cannot run proc.exec", async () => {
    const res = await post(port, body("proc.exec", { cmd: "node", args: ["--version"] }), {
      "X-GM-Token": mcpToken
    });
    expect(JSON.parse(res.body).ok).toBe(false);
    expect(JSON.parse(res.body).error.code).toBe("E_FORBIDDEN");
  });

  test("N3: MCP token may still write the work root", async () => {
    await post(
      port,
      body("fs.mkdir", { ref: { root: "project", projectId: "demo", path: "." } }),
      { "X-GM-Token": token }
    );
    await post(port, body("work.create", { projectId: "demo", runId: "r1" }), {
      "X-GM-Token": token
    });
    const res = await post(
      port,
      body("fs.write", {
        ref: { root: "work", projectId: "demo", runId: "r1", path: "w.txt" },
        content: "ok"
      }),
      { "X-GM-Token": mcpToken }
    );
    expect(JSON.parse(res.body).ok).toBe(true);
  });

  test("N3b: MCP token is denied every real-state / spawn / elevation write", async () => {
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
    for (const [method, params] of denied) {
      const res = await post(port, body(method, params), { "X-GM-Token": mcpToken });
      const json = JSON.parse(res.body);
      expect({ method, ok: json.ok, code: json.error?.code }).toEqual({
        method,
        ok: false,
        code: "E_FORBIDDEN"
      });
    }
  });

  test("N3b: MCP token keeps work/read-only capability (including cageApply)", async () => {
    const ui = { "X-GM-Token": token };
    const html = '<!doctype html><html><body><main id="app">hello</main></body></html>\n';
    await post(
      port,
      body(RPC.fs.mkdir, { ref: { root: "project", projectId: "demo", path: "." } }),
      ui
    );
    await post(
      port,
      body(RPC.fs.write, {
        ref: { root: "project", projectId: "demo", path: "index.html" },
        content: html
      }),
      ui
    );
    await post(
      port,
      body(RPC.fs.write, {
        ref: { root: "project", projectId: "demo", path: "hello.txt" },
        content: "hi"
      }),
      ui
    );
    await post(port, body(RPC.work.create, { projectId: "demo", runId: "m1" }), ui);
    await post(port, body(RPC.work.create, { projectId: "demo", runId: "m2" }), ui);

    const allowed: Array<[string, Record<string, unknown>]> = [
      [RPC.fs.stat, { ref: { root: "project", projectId: "demo", path: "hello.txt" } }],
      [RPC.fs.list, { ref: { root: "project", projectId: "demo", path: "." } }],
      [RPC.fs.read, { ref: { root: "project", projectId: "demo", path: "hello.txt" } }],
      [
        RPC.fs.write,
        { ref: { root: "work", projectId: "demo", runId: "m1", path: "w.txt" }, content: "w" }
      ],
      [RPC.fs.mkdir, { ref: { root: "work", projectId: "demo", runId: "m1", path: "sub" } }],
      [
        RPC.fs.write,
        {
          ref: { root: "work", projectId: "demo", runId: "m1", path: "sub/x.txt" },
          content: "x"
        }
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
                content:
                  '<!doctype html><html><body><main id="app">world</main></body></html>\n'
              }
            ]
          }
        }
      ]
    ];

    for (const [method, params] of allowed) {
      const res = await post(port, body(method, params), { "X-GM-Token": mcpToken });
      const json = JSON.parse(res.body);
      expect({ method, ok: json.ok, code: json.error?.code }).toEqual({
        method,
        ok: true,
        code: undefined
      });
    }
  });

  test("N4: node preload flags are rejected", async () => {
    for (const args of [
      ["-r", "./x.js"],
      ["--require", "./x.js"],
      ["--loader", "./x.mjs"],
      ["--import", "./x.mjs"]
    ]) {
      const res = await post(port, body("proc.exec", { cmd: "node", args }), {
        "X-GM-Token": token
      });
      expect(JSON.parse(res.body).error.code).toBe("E_SPAWN_DENIED");
    }
  });

  test("N4: node only runs .js/.mjs/.cjs scripts", async () => {
    const res = await post(port, body("proc.exec", { cmd: "node", args: ["notes.txt"] }), {
      "X-GM-Token": token
    });
    expect(JSON.parse(res.body).error.code).toBe("E_SPAWN_DENIED");
  });

  test("N4: node --run is rejected", async () => {
    const res = await post(port, body("proc.exec", { cmd: "node", args: ["--run", "build"] }), {
      "X-GM-Token": token
    });
    expect(JSON.parse(res.body).error.code).toBe("E_SPAWN_DENIED");
  });

  test("N4: NODE_OPTIONS / NODE_PATH overrides are stripped from the child", async () => {
    const script = path.join(root, "print-node-env.cjs");
    fs.writeFileSync(
      script,
      "process.stdout.write(JSON.stringify({nodeOptions: process.env.NODE_OPTIONS ?? null, nodePath: process.env.NODE_PATH ?? null}));\n",
      "utf8"
    );
    const res = await post(
      port,
      body("proc.exec", {
        cmd: "node",
        args: [script],
        env: { NODE_OPTIONS: "-r ./evil.cjs", NODE_PATH: "C:\\evil" }
      }),
      { "X-GM-Token": token }
    );
    const json = JSON.parse(res.body);
    expect(json.ok).toBe(true);
    const seen = JSON.parse(json.result.stdout);
    expect(seen.nodeOptions).toBeNull();
    expect(seen.nodePath).toBeNull();
  });

  test("N5: fs.write requires a string content", async () => {
    const res = await post(
      port,
      body("fs.write", {
        ref: { root: "project", projectId: "demo", path: "x.txt" },
        content: { not: "a string" }
      }),
      { "X-GM-Token": token }
    );
    expect(JSON.parse(res.body).error.code).toBe("E_BAD_REQUEST");
  });

  test("N5: fs.copy requires object from/to", async () => {
    const res = await post(
      port,
      body("fs.copy", {
        from: "project:demo",
        to: { root: "project", projectId: "demo", path: "dst" }
      }),
      { "X-GM-Token": token }
    );
    expect(JSON.parse(res.body).error.code).toBe("E_BAD_REQUEST");
  });

  test("N5: state.restore requires a numeric seq", async () => {
    const res = await post(port, body("state.restore", { projectId: "demo", seq: "not-a-number" }), {
      "X-GM-Token": token
    });
    expect(JSON.parse(res.body).error.code).toBe("E_BAD_REQUEST");
  });

  test("N3a: MCP token cannot exchange itself for a UI token via /api/session", async () => {
    const res = await rawRequest(port, {
      method: "POST",
      path: "/api/session",
      headers: { "X-GM-Token": mcpToken, "Content-Type": "application/json" },
      body: "{}"
    });
    expect(res.status).toBe(404);
    expect(res.body).not.toContain(token);
    expect(JSON.parse(res.body).token).toBeUndefined();
  });

  test("N3a: /api/session is not a token endpoint for any method", async () => {
    const withToken = await rawRequest(port, {
      method: "GET",
      path: "/api/session",
      headers: { "X-GM-Token": mcpToken }
    });
    expect(withToken.status).toBe(404);
    const bare = await rawRequest(port, { method: "GET", path: "/api/session" });
    expect(bare.status).toBe(404);
  });

  test("N3a: the daemon-served page carries the UI token and it can call RPC", async () => {
    const page = await rawRequest(port, { method: "GET", path: "/" });
    expect(page.status).toBe(200);
    const match = /window\.__GM_TOKEN__\s*=\s*"([^"]+)"/.exec(page.body);
    expect(match).toBeTruthy();
    const pageToken = match ? match[1] : "";
    expect(pageToken).toBe(token);
    expect(page.body).toContain("window.__GM_PROTOCOL_VERSION__");
    const res = await post(port, body("sys.health"), { "X-GM-Token": pageToken });
    expect(JSON.parse(res.body).ok).toBe(true);
  });

  test("loopback origin whitelist blocks DNS-rebinding Host==Origin (#4)", async () => {
    const res = await rawRequest(port, {
      method: "POST",
      path: "/api/rpc",
      headers: { Origin: "http://evil.com", Host: "evil.com" }
    });
    expect(res.status).toBe(403);
  });

  test("/api/stream requires a token (#16)", async () => {
    const res = await rawRequest(port, { method: "GET", path: "/api/stream" });
    expect(res.status).toBe(401);
  });

  test("daemon source contains no shell:true", () => {
    const dir = path.join(__dirname, "..", "src");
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
          if (/shell\s*:\s*true/.test(text)) {
            hits.push(full);
          }
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
