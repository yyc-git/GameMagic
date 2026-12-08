import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { createApp } from "../src/server";
import { ensureToken } from "../src/token";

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

describe("rpc auth and spawn guards", () => {
  let root = "";
  let server: http.Server;
  let port = 0;
  let token = "";

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-rpc-security-"));
    process.env.GM_PROJECTS_DIR = path.join(root, "projects");
    process.env.GM_REPO_ROOT = root;
    process.env.GM_ARCH = "v02";
    fs.mkdirSync(process.env.GM_PROJECTS_DIR, { recursive: true });
    server = createApp();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    port = (server.address() as AddressInfo).port;
    token = ensureToken();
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
