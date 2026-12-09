import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { sanitizeChildEnv } from "../src/env";
import { procExec } from "../src/proc";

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
    "spawn-env.feature"
  )
);

const SECRET = "BDD_SECRET_SENTINEL";
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved.GM_TCB_API_KEY = process.env.GM_TCB_API_KEY;
  saved.GM_TEO_CREDENTIALS = process.env.GM_TEO_CREDENTIALS;
  process.env.GM_TCB_API_KEY = SECRET;
  process.env.GM_TEO_CREDENTIALS = `${SECRET}_PATH`;
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

defineFeature(feature, (test) => {
  test("凭据变量与危险 Node 变量被剔除", ({ given, when, then, and }) => {
    let overrides: Record<string, string> = {};
    let env: NodeJS.ProcessEnv = {};

    given(/^进程环境中设置了疑似凭据变量$/, () => {
      expect(process.env.GM_TCB_API_KEY).toBe(SECRET);
    });

    given(/^调用方显式覆盖 NODE_OPTIONS 与 NODE_PATH$/, () => {
      overrides = { NODE_OPTIONS: "-r ./evil.cjs", NODE_PATH: "C:\\evil" };
    });

    when(/^用 sanitizeChildEnv 生成子进程环境$/, () => {
      env = sanitizeChildEnv(overrides);
    });

    then(/^结果中不应包含 GM_TCB_API_KEY 等凭据$/, () => {
      expect(env.GM_TCB_API_KEY).toBeUndefined();
      expect(env.GM_TEO_CREDENTIALS).toBeUndefined();
      expect(JSON.stringify(env)).not.toContain(SECRET);
    });

    and(/^结果中不应包含 NODE_OPTIONS 与 NODE_PATH$/, () => {
      expect(env.NODE_OPTIONS).toBeUndefined();
      expect(env.NODE_PATH).toBeUndefined();
    });
  });

  test("node --run 被拒绝", ({ given, when, then }) => {
    let code = "";

    given(/^进程环境中设置了疑似凭据变量$/, () => {
      expect(process.env.GM_TCB_API_KEY).toBe(SECRET);
    });

    given(/^proc\.exec 可用$/, () => {
      expect(typeof procExec).toBe("function");
    });

    when(/^以 cmd "([^"]+)" 与参数 "--run" "build" 调用 proc\.exec$/, (cmd: string) => {
      try {
        procExec({ cmd, args: ["--run", "build"] });
      } catch (err) {
        code = (err as { code?: string }).code ?? "";
      }
    });

    then(/^应返回错误码 (E_[A-Z_]+)$/, (expected: string) => {
      expect(code).toBe(expected);
    });
  });

  test("spawn 门禁扫描所有站点", ({ given, when, then }) => {
    let result: ReturnType<typeof spawnSync> | null = null;

    given(/^进程环境中设置了疑似凭据变量$/, () => {
      expect(process.env.GM_TCB_API_KEY).toBe(SECRET);
    });

    given(/^仓库内所有 spawn 站点$/, () => {
      expect(path.resolve(repoRoot, "scripts", "spawn-env-check.ts")).toBeTruthy();
    });

    when(/^运行 scripts\/spawn-env-check\.ts$/, () => {
      result = spawnSync(
        process.execPath,
        ["--import", "tsx", path.join(repoRoot, "scripts", "spawn-env-check.ts")],
        { cwd: repoRoot, encoding: "utf8", timeout: 120000 }
      );
    });

    then(/^门禁应以 (\d+) 退出并在 PASS 中声明每个站点都已过滤$/, (code: string) => {
      expect(result!.status).toBe(Number(code));
      const output = `${result!.stdout || ""}${result!.stderr || ""}`;
      expect(output).toContain("PASS spawn-env");
      expect(output).toContain("every spawn site");
    });
  });
});
