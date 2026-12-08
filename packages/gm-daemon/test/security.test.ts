import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { createProject } from "../src/core";
import { createApp } from "../src/server";

interface RawResponse {
  status: number;
  body: string;
}

describe("security regressions", () => {
  let parentRoot = "";
  let projectsRoot = "";
  let server: http.Server;
  let port = 0;

  function rawRequest(options: {
    method?: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
  }): Promise<RawResponse> {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          method: options.method || "GET",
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

  beforeAll(async () => {
    parentRoot = fs.mkdtempSync(path.join(os.tmpdir(), "gm-security-"));
    projectsRoot = path.join(parentRoot, "projects");
    fs.mkdirSync(projectsRoot, { recursive: true });
    process.env.GM_PROJECTS_DIR = projectsRoot;
    process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../..");
    process.env.GM_ARCH = "v01";

    const sentinelDir = path.join(parentRoot, ".gamemagic", "events");
    fs.mkdirSync(sentinelDir, { recursive: true });
    fs.writeFileSync(
      path.join(sentinelDir, "2026-01-01.jsonl"),
      JSON.stringify({
        seq: 1,
        v: 1,
        ts: new Date().toISOString(),
        actor: "audit",
        type: "step.done",
        payload: { sentinel: "SENTINEL_PARENT" }
      }) + "\n",
      "utf8"
    );

    server = createApp();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(parentRoot, { recursive: true, force: true });
  });

  test("#1 requirement is HTML-escaped in index.html and README.md", async () => {
    const requirement = "<script>alert(1)</script>";
    const created = await createProject({ name: "xss-proj", requirement });

    const html = fs.readFileSync(path.join(projectsRoot, created.id, "index.html"), "utf8");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;/script&gt;");

    const readme = fs.readFileSync(path.join(projectsRoot, created.id, "README.md"), "utf8");
    expect(readme).not.toContain("<script");
    expect(readme).toContain("&lt;script&gt;");
  });

  test("#1 normal chinese text and newlines still render", async () => {
    const requirement = "第一行\n第二行 <b>粗体</b>";
    const created = await createProject({ name: "normal-proj", requirement });

    const html = fs.readFileSync(path.join(projectsRoot, created.id, "index.html"), "utf8");
    expect(html).toContain("第一行\n第二行");
    expect(html).toContain("&lt;b&gt;粗体&lt;/b&gt;");
  });

  test.each(["%2e%2e%2f", "..%2f", "%2e%2e%5c"])(
    "#2 projectId %s cannot escape projectsRoot",
    async (encoded) => {
      const res = await rawRequest({ path: `/api/projects/${encoded}/events` });
      expect([400, 403]).toContain(res.status);
      expect(res.body).not.toContain("SENTINEL_PARENT");
    }
  );

  test("#4 POST with a foreign Origin is rejected", async () => {
    const res = await rawRequest({
      method: "POST",
      path: "/api/projects",
      headers: { "Content-Type": "application/json", Origin: "http://evil.example" },
      body: JSON.stringify({ name: "cors-proj", requirement: "x" })
    });
    expect(res.status).toBe(403);
    expect(fs.existsSync(path.join(projectsRoot, "cors-proj"))).toBe(false);
  });

  test("#3 deploy module rejects malicious projectId without executing it", async () => {
    const deployModule = require(path.join(
      process.env.GM_REPO_ROOT as string,
      "platform-modules",
      "flow-deploy",
      "src",
      "index.ts"
    )) as { run: (ctx: Record<string, unknown>) => Promise<unknown> };

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-deploy-"));
    const ctx = {
      project: { id: "a&mkdir INJECTED &" },
      append: () => undefined,
      log: () => undefined,
      rpc: { call: () => Promise.reject(new Error("should not be called")) }
    };
    await expect(Promise.resolve(deployModule.run(ctx))).rejects.toThrow(/不合法/);
    expect(fs.existsSync(path.join(workDir, "INJECTED"))).toBe(false);
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  test("#3 HTTP deploy with malicious projectId is rejected and creates nothing", async () => {
    const malformed = encodeURIComponent("a&mkdir INJECTED &");
    const res = await rawRequest({ method: "POST", path: `/api/projects/${malformed}/deploy` });
    expect(res.status).toBe(400);
    expect(fs.existsSync(path.join(projectsRoot, "INJECTED"))).toBe(false);
    expect(fs.existsSync(path.join(projectsRoot, "a&mkdir INJECTED &", "INJECTED"))).toBe(false);
  });

  test("#9 static server rejects sibling-prefix traversal", async () => {
    const res = await rawRequest({ path: "/..%2fdist-evil/x" });
    expect(res.status).toBe(403);
  });
});
