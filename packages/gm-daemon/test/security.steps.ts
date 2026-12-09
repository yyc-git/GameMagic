import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { createProject } from "../src/core";
import { createApp } from "../src/server";
import { run as deployRun } from "../../../platform-modules/flow-deploy/src/index";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "security.feature"));

interface RawResponse {
  status: number;
  body: string;
}

let parentRoot = "";
let projectsRoot = "";
let server: http.Server;
let port = 0;
let last: RawResponse | null = null;
let multi: RawResponse[] = [];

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

defineFeature(feature, (test) => {
  test("恶意需求在 index.html 与 README.md 中被转义", ({ given, when, then, and }) => {
    let createdId = "";

    given(/^daemon 已在临时端口启动并带安全根目录$/, () => {
      expect(port).toBeGreaterThan(0);
      expect(fs.existsSync(projectsRoot)).toBe(true);
    });

    when(/^创建项目 "([^"]+)" 需求为 "([^"]+)"$/, async (name: string, requirement: string) => {
      const created = await createProject({ name, requirement });
      createdId = created.id;
    });

    then(/^index\.html 与 README\.md 不应含原始 script 标签$/, () => {
      const html = fs.readFileSync(path.join(projectsRoot, createdId, "index.html"), "utf8");
      const readme = fs.readFileSync(path.join(projectsRoot, createdId, "README.md"), "utf8");
      expect(html).not.toContain("<script");
      expect(readme).not.toContain("<script");
    });

    and(/^二者应含转义后的 &lt;script&gt;$/, () => {
      const html = fs.readFileSync(path.join(projectsRoot, createdId, "index.html"), "utf8");
      const readme = fs.readFileSync(path.join(projectsRoot, createdId, "README.md"), "utf8");
      expect(html).toContain("&lt;script&gt;");
      expect(html).toContain("&lt;/script&gt;");
      expect(readme).toContain("&lt;script&gt;");
    });
  });

  test("正常中文与换行仍然保留", ({ given, when, then, and }) => {
    let createdId = "";

    given(/^daemon 已在临时端口启动并带安全根目录$/, () => {
      expect(port).toBeGreaterThan(0);
      expect(fs.existsSync(projectsRoot)).toBe(true);
    });

    when(/^创建项目 "([^"]+)" 需求为 "([^"]+)"$/, async (name: string, requirement: string) => {
      const normalized = requirement.replace(/\\n/g, "\n");
      const created = await createProject({ name, requirement: normalized });
      createdId = created.id;
    });

    then(/^index\.html 应保留换行与中文$/, () => {
      const html = fs.readFileSync(path.join(projectsRoot, createdId, "index.html"), "utf8");
      expect(html).toContain("第一行\n第二行");
    });

    and(/^粗体标签应被转义$/, () => {
      const html = fs.readFileSync(path.join(projectsRoot, createdId, "index.html"), "utf8");
      expect(html).toContain("&lt;b&gt;粗体&lt;/b&gt;");
    });
  });

  test("恶意 projectId 无法穿越 projectsRoot", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动并带安全根目录$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^用 (\d+) 种编码 projectId 请求事件$/, async () => {
      const variants = ["%2e%2e%2f", "..%2f", "%2e%2e%5c"];
      multi = [];
      for (const encoded of variants) {
        multi.push(await rawRequest({ path: `/api/projects/${encoded}/events` }));
      }
    });

    then(/^状态码应为 (\d+) 或 (\d+)$/, (a: string, b: string) => {
      expect(multi).toHaveLength(3);
      for (const result of multi) {
        expect([Number(a), Number(b)]).toContain(result.status);
      }
    });

    and(/^响应不应泄露父目录哨兵$/, () => {
      for (const result of multi) {
        expect(result.body).not.toContain("SENTINEL_PARENT");
      }
    });
  });

  test("外源 Origin 的创建请求被拒绝", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动并带安全根目录$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^使用外源 Origin POST \/api\/projects$/, async () => {
      last = await rawRequest({
        method: "POST",
        path: "/api/projects",
        headers: { "Content-Type": "application/json", Origin: "http://evil.example" },
        body: JSON.stringify({ name: "cors-proj", requirement: "x" })
      });
    });

    then(/^应返回 (\d+)$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
    });

    and(/^项目目录不应被创建$/, () => {
      expect(fs.existsSync(path.join(projectsRoot, "cors-proj"))).toBe(false);
    });
  });

  test("恶意 projectId 的部署被拒绝且不执行", ({ given, when, then, and }) => {
    let deployError: Error | null = null;

    given(/^daemon 已在临时端口启动并带安全根目录$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^直接以恶意 projectId 调用 flow-deploy$/, async () => {
      const ctx = {
        project: { id: "a&mkdir INJECTED &" },
        append: () => undefined,
        log: () => undefined,
        rpc: { call: () => Promise.reject(new Error("should not be called")) }
      };
      try {
        await deployRun(ctx as any);
      } catch (err) {
        deployError = err as Error;
      }
    });

    then(/^应报 projectId 不合法$/, () => {
      expect(deployError?.message).toMatch(/不合法/);
    });

    and(/^不应创建 INJECTED 目录$/, () => {
      expect(fs.existsSync(path.join(projectsRoot, "INJECTED"))).toBe(false);
      expect(fs.existsSync(path.join(process.cwd(), "INJECTED"))).toBe(false);
    });

    when(/^通过 HTTP 以恶意 projectId 请求部署$/, async () => {
      const malformed = encodeURIComponent("a&mkdir INJECTED &");
      last = await rawRequest({ method: "POST", path: `/api/projects/${malformed}/deploy` });
    });

    then(/^应返回 (\d+)$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
    });

    and(/^项目根不应出现 INJECTED$/, () => {
      expect(fs.existsSync(path.join(projectsRoot, "INJECTED"))).toBe(false);
      expect(fs.existsSync(path.join(projectsRoot, "a&mkdir INJECTED &", "INJECTED"))).toBe(false);
    });
  });

  test("静态服务器拒绝兄弟前缀穿越", ({ given, when, then }) => {
    given(/^daemon 已在临时端口启动并带安全根目录$/, () => {
      expect(port).toBeGreaterThan(0);
    });

    when(/^请求 "([^"]+)"$/, async (target: string) => {
      last = await rawRequest({ path: target });
    });

    then(/^应返回 (\d+)$/, (status: string) => {
      expect(last?.status).toBe(Number(status));
    });
  });
});
