import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import type { CageCheck, CageSpec } from "gm-protocol-edit";
import { getEvents } from "../../src/core";
import { workCreate } from "../../src/work";
import { cageAndApply, makePatch, runCage, runCageWithRetry } from "../../src/cage";

jest.setTimeout(120000);

const feature = loadFeature(path.join(__dirname, "..", "features", "cage.feature"));

const HTML_WITH_TARGET =
  '<!doctype html><html><body><main id="app">hello</main></body></html>\n';
const HTML_NEW_TARGET =
  '<!doctype html><html><body><main id="app">world</main></body></html>\n';
const HTML_NO_TARGET = '<!doctype html><html><body><div>no target</div></body></html>\n';

const roots: string[] = [];
let root = "";
let projectId = "demo";

function projectRoot(): string {
  return path.join(root, projectId);
}

function baseSpec(overrides: Partial<CageSpec> = {}): CageSpec {
  return {
    scope: ["index.html"],
    mechanismPaths: ["kernel/**"],
    dependenciesLocked: true,
    runtime: { path: "index.html", selector: "#app" },
    ...overrides
  };
}

function setupProject(): void {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-cage-bdd-"));
  roots.push(root);
  process.env.GM_PROJECTS_DIR = root;
  process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../../..");
  const dir = projectRoot();
  fs.mkdirSync(path.join(dir, ".gamemagic"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ".gamemagic", "config.json"),
    JSON.stringify({ id: projectId, name: projectId, createdAt: new Date().toISOString() }),
    "utf8"
  );
  fs.writeFileSync(path.join(dir, "index.html"), HTML_WITH_TARGET, "utf8");
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "demo", version: "1.0.0", dependencies: {}, scripts: {} }, null, 2),
    "utf8"
  );
  fs.mkdirSync(path.join(dir, "kernel"), { recursive: true });
  fs.writeFileSync(path.join(dir, "kernel", "index.ts"), "export const x = 1;\n", "utf8");
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
}

function firstFailure(checks: CageCheck[]): CageCheck | undefined {
  return checks.find((check) => !check.ok);
}

afterEach(() => {
  delete process.env.GM_PROJECTS_DIR;
  for (const dir of roots.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    } catch {
      // best effort on Windows file locks
    }
  }
});

defineFeature(feature, (test) => {
  test("①结构不合法触发重试且不超过 3 次", ({ given, when, then, and }) => {
    let attemptsSeen = 0;
    let lastExample = "";
    let retry = await0();

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^agent 连续输出非法结构$/, () => {
      attemptsSeen = 0;
    });

    when(/^用 runCageWithRetry 重试$/, async () => {
      retry = await runCageWithRetry(
        baseSpec(),
        async (attempt, example) => {
          attemptsSeen = attempt;
          lastExample = example;
          return { not: "a patch" };
        },
        projectRoot(),
        3
      );
    });

    then(/^最多尝试 3 次后返回失败$/, () => {
      expect(attemptsSeen).toBe(3);
      expect(retry.attempts).toBeLessThanOrEqual(3);
      expect(retry.needsRetry).toBe(true);
      expect(retry.patch).toBeNull();
    });

    and(/^重试提示里应附带合法样例$/, () => {
      expect(lastExample).toContain("files");
      expect(lastExample).toContain("path");
    });

    when(/^agent 在第 3 次输出结构合法但越界的 patch$/, async () => {
      attemptsSeen = 0;
      retry = await runCageWithRetry(
        baseSpec(),
        async (attempt, example) => {
          attemptsSeen = attempt;
          lastExample = example;
          if (attempt < 3) {
            return { bad: true };
          }
          return makePatch({ "evil.txt": "x" });
        },
        projectRoot(),
        3
      );
    });

    then(/^重试在第 3 次后停止且 needsRetry 为 false$/, () => {
      expect(attemptsSeen).toBe(3);
      expect(retry.needsRetry).toBe(false);
      expect(retry.patch).not.toBeNull();
      expect(retry.checks[0].ok).toBe(true);
      expect(retry.checks[1].ok).toBe(false);
    });
  });

  test("②改到 scope 外文件被拒", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^规范 scope 只允许 "([^"]+)"$/, (file: string) => {
      expect(file).toBe("index.html");
    });

    when(/^patch 同时修改 "([^"]+)" 与 "([^"]+)"$/, async (inScope: string, outScope: string) => {
      checks = await runCage(
        baseSpec(),
        makePatch({ [inScope]: HTML_NEW_TARGET, [outScope]: "evil" }),
        projectRoot()
      );
    });

    then(/^卡在第 (\d+) 道且 detail 含 "([^"]+)"$/, (id: string, text: string) => {
      const failure = firstFailure(checks);
      expect(failure?.id).toBe(Number(id));
      expect(failure?.detail).toContain(text);
    });
  });

  test("③修改机制文件被拒", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^规范把 "([^"]+)" 列为机制路径$/, (pattern: string) => {
      expect(pattern).toBe("kernel/**");
    });

    when(/^patch 修改 "([^"]+)"$/, async (file: string) => {
      checks = await runCage(
        baseSpec({ scope: [file] }),
        makePatch({ [file]: "export const x = 2;\n" }),
        projectRoot()
      );
    });

    then(/^卡在第 (\d+) 道$/, (id: string) => {
      const failure = firstFailure(checks);
      expect(failure?.id).toBe(Number(id));
      expect(failure?.detail).toContain("机制文件");
    });
  });

  test("④新增依赖被拒", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^项目 package\.json 的 dependencies 为空$/, () => {
      const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot(), "package.json"), "utf8"));
      expect(pkg.dependencies).toEqual({});
    });

    when(/^patch 给 package\.json 新增 "([^"]+)"$/, async (dependency: string) => {
      const content = JSON.stringify(
        { name: "demo", version: "1.0.0", dependencies: { [dependency]: "1.0.0" }, scripts: {} },
        null,
        2
      );
      checks = await runCage(
        baseSpec({ scope: ["package.json"] }),
        makePatch({ "package.json": content }),
        projectRoot()
      );
    });

    then(/^卡在第 (\d+) 道$/, (id: string) => {
      const failure = firstFailure(checks);
      expect(failure?.id).toBe(Number(id));
      expect(failure?.detail).toContain("新增依赖");
    });
  });

  test("⑤类型检查不过被拒", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^patch 写入类型错误的 TypeScript$/, () => {
      // the patch below is intentionally not type-safe
    });

    when(/^执行七道检测$/, async () => {
      checks = await runCage(
        baseSpec({ scope: ["src/bad.ts"] }),
        makePatch({ "src/bad.ts": 'export const n: number = "not a number";\n' }),
        projectRoot()
      );
    });

    then(/^卡在第 (\d+) 道且 detail 含 "([^"]+)"$/, (id: string, text: string) => {
      const failure = firstFailure(checks);
      expect(failure?.id).toBe(Number(id));
      expect(failure?.detail.toLowerCase()).toContain(text.toLowerCase());
    });
  });

  test("⑥运行期目标元素缺失被拒", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^页面被改成不含 "([^"]+)"$/, (selector: string) => {
      expect(selector).toBe("#app");
    });

    when(/^执行七道检测$/, async () => {
      checks = await runCage(
        baseSpec(),
        makePatch({ "index.html": HTML_NO_TARGET }),
        projectRoot()
      );
    });

    then(/^卡在第 (\d+) 道$/, (id: string) => {
      const failure = firstFailure(checks);
      expect(failure?.id).toBe(Number(id));
      expect(failure?.detail).toContain("#app");
    });
  });

  test("⑦回归场景存在但无 test 脚本时标注 skipped", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^项目 inherited 下有一个场景但没有 test 脚本$/, () => {
      const specs = path.join(projectRoot(), ".gamemagic", "specs", "inherited");
      fs.mkdirSync(specs, { recursive: true });
      fs.writeFileSync(
        path.join(specs, "sample.feature"),
        [
          "Feature: inherited",
          "  Scenario: inherited keeps working",
          "    Given something",
          "    When something",
          "    Then something"
        ].join("\n"),
        "utf8"
      );
    });

    when(/^执行七道检测$/, async () => {
      checks = await runCage(
        baseSpec(),
        makePatch({ "index.html": HTML_NEW_TARGET }),
        projectRoot()
      );
    });

    then(/^第 7 道应为跳过且不阻塞$/, () => {
      const testCheck = checks.find((check) => check.id === 7);
      expect(testCheck).toBeTruthy();
      expect(testCheck?.ok).toBe(true);
      expect(testCheck?.skipped).toBe(true);
      expect(testCheck?.detail).toContain("skipped");
      expect(testCheck?.detail).toContain("没有 test 脚本");
    });
  });

  test("⑧有场景且有 test 脚本时第 7 道通过", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^项目 inherited 下有一个场景且有可执行的 test 脚本$/, () => {
      const dir = projectRoot();
      const specs = path.join(dir, ".gamemagic", "specs", "inherited");
      fs.mkdirSync(specs, { recursive: true });
      fs.writeFileSync(
        path.join(specs, "sample.feature"),
        [
          "Feature: inherited",
          "  Scenario: inherited keeps working",
          "    Given something",
          "    When something",
          "    Then something"
        ].join("\n"),
        "utf8"
      );
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify(
          {
            name: "demo",
            version: "1.0.0",
            dependencies: {},
            scripts: { test: "jest" }
          },
          null,
          2
        ),
        "utf8"
      );
      // #8 combo + N6 positive: the test really loads the .feature through
      // jest-cucumber (which also needs the overlay node_modules junction), so
      // gate #7 must treat the feature as truly executed.
      fs.writeFileSync(
        path.join(dir, "ok.test.js"),
        [
          "const { loadFeature, defineFeature } = require('jest-cucumber');",
          "const feature = loadFeature('./.gamemagic/specs/inherited/sample.feature');",
          "defineFeature(feature, (test) => {",
          "  test('inherited keeps working', ({ given, when, then }) => {",
          "    given('something', () => {});",
          "    when('something', () => {});",
          "    then('something', () => {});",
          "  });",
          "});"
        ].join("\n"),
        "utf8"
      );
    });

    when(/^执行七道检测$/, async () => {
      checks = await runCage(
        baseSpec(),
        makePatch({ "index.html": HTML_NEW_TARGET }),
        projectRoot()
      );
    });

    then(/^第 7 道应为通过$/, () => {
      const testCheck = checks.find((check) => check.id === 7);
      expect(testCheck).toBeTruthy();
      expect(testCheck?.ok).toBe(true);
      expect(testCheck?.skipped).toBeFalsy();
      expect(testCheck?.detail).toContain("通过");
      expect(testCheck?.detail).toContain("已由测试加载执行");
    });
  });

  test("⑨有场景但测试未加载 .feature 时第 7 道标 skipped", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^项目 inherited 下有场景且 jest 能跑但没有任何测试加载该 feature$/, () => {
      const dir = projectRoot();
      const specs = path.join(dir, ".gamemagic", "specs", "inherited");
      fs.mkdirSync(specs, { recursive: true });
      fs.writeFileSync(
        path.join(specs, "sample.feature"),
        ["Feature: inherited", "  Scenario: inherited keeps working", "    Given something"].join(
          "\n"
        ),
        "utf8"
      );
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify(
          {
            name: "demo",
            version: "1.0.0",
            dependencies: {},
            scripts: { test: "jest" }
          },
          null,
          2
        ),
        "utf8"
      );
      // A passing suite that never loads the feature: gate #7 must not claim
      // the scenario was verified.
      fs.writeFileSync(
        path.join(dir, "ok.test.js"),
        "test('unrelated', () => { expect(1).toBe(1); });\n",
        "utf8"
      );
    });

    when(/^执行七道检测$/, async () => {
      checks = await runCage(
        baseSpec(),
        makePatch({ "index.html": HTML_NEW_TARGET }),
        projectRoot()
      );
    });

    then(/^第 7 道应为跳过且不阻塞$/, () => {
      const testCheck = checks.find((check) => check.id === 7);
      expect(testCheck).toBeTruthy();
      expect(testCheck?.ok).toBe(true);
      expect(testCheck?.skipped).toBe(true);
      expect(testCheck?.detail).toContain("未被任何测试加载执行");
    });
  });

  test("七道全过才 apply", ({ given, when, then, and }) => {
    const spec = baseSpec();
    let result: Awaited<ReturnType<typeof cageAndApply>>;

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^scope 允许 "([^"]+)" 且页面含 "([^"]+)"$/, (file: string, selector: string) => {
      expect(file).toBe("index.html");
      expect(selector).toBe("#app");
    });

    when(/^经笼子应用 patch$/, async () => {
      const created = workCreate({ projectId });
      result = await cageAndApply({
        projectId,
        runId: created.runId,
        spec,
        patch: makePatch({ "index.html": HTML_NEW_TARGET })
      });
    });

    then(/^七道检测全为 true$/, () => {
      expect(result.ok).toBe(true);
      expect(result.blockedAt).toBeNull();
      expect(result.checks).toHaveLength(7);
      expect(result.checks.every((check) => check.ok)).toBe(true);
      expect(result.checks.map((check) => check.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });

    and(/^事件流包含 cage\.passed 与 ai\.patch\.applied$/, () => {
      const events = getEvents(projectId);
      expect(events.some((event) => event.type === "cage.passed")).toBe(true);
      const applied = events.find((event) => event.type === "ai.patch.applied");
      expect(applied).toBeTruthy();
      expect(applied?.payload.fileCount).toBe(1);
      expect(Array.isArray(applied?.payload.checks)).toBe(true);
      expect(fs.readFileSync(path.join(projectRoot(), "index.html"), "utf8")).toContain("world");
    });
  });

  test("⑩未命中声明目标时第 2 道拒绝", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^规范要求必须修改 "([^"]+)"$/, (file: string) => {
      expect(file).toBe("index.html");
    });

    when(/^patch 只修改 scope 内的 "([^"]+)"$/, async (file: string) => {
      checks = await runCage(
        baseSpec({ scope: ["index.html", "style.css"], mustTouch: ["index.html"] }),
        makePatch({ [file]: "body { color: red; }\n" }),
        projectRoot()
      );
    });

    then(/^卡在第 (\d+) 道且 detail 含 "([^"]+)"$/, (id: string, text: string) => {
      const failure = firstFailure(checks);
      expect(failure?.id).toBe(Number(id));
      expect(failure?.detail).toContain(text);
    });
  });

  test("⑪非 jest 测试脚本时第 7 道标 skipped 且不冒充通过", ({ given, when, then }) => {
    let checks: CageCheck[] = [];

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^项目 inherited 下有场景但 test 脚本不是 jest$/, () => {
      const dir = projectRoot();
      const specs = path.join(dir, ".gamemagic", "specs", "inherited");
      fs.mkdirSync(specs, { recursive: true });
      fs.writeFileSync(
        path.join(specs, "sample.feature"),
        ["Feature: inherited", "  Scenario: keeps working", "    Given something"].join("\n"),
        "utf8"
      );
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify(
          { name: "demo", version: "1.0.0", dependencies: {}, scripts: { test: "vitest" } },
          null,
          2
        ),
        "utf8"
      );
    });

    when(/^执行七道检测$/, async () => {
      checks = await runCage(
        baseSpec(),
        makePatch({ "index.html": HTML_NEW_TARGET }),
        projectRoot()
      );
    });

    then(/^第 7 道应为跳过且 detail 含 "([^"]+)"$/, (text: string) => {
      const testCheck = checks.find((check) => check.id === 7);
      expect(testCheck).toBeTruthy();
      expect(testCheck?.ok).toBe(true);
      expect(testCheck?.skipped).toBe(true);
      expect(testCheck?.detail).toContain(text);
    });
  });

  test("卡住时自动回退且项目不变", ({ given, when, then, and }) => {
    const spec = baseSpec();
    let result: Awaited<ReturnType<typeof cageAndApply>>;

    given(/^一个隔离的临时项目 "([^"]+)" 与基础规范$/, (id: string) => {
      projectId = id;
      setupProject();
    });

    given(/^scope 只允许 "([^"]+)"$/, (file: string) => {
      expect(file).toBe("index.html");
    });

    when(/^提交一个改了 scope 外文件的 patch$/, async () => {
      const before = fs.readFileSync(path.join(projectRoot(), "index.html"), "utf8");
      const created = workCreate({ projectId });
      result = await cageAndApply({
        projectId,
        runId: created.runId,
        spec,
        patch: makePatch({ "index.html": HTML_NEW_TARGET, "evil.txt": "evil" })
      });
      expect(fs.readFileSync(path.join(projectRoot(), "index.html"), "utf8")).toBe(before);
    });

    then(/^不 apply 且 "([^"]+)" 内容不变$/, (file: string) => {
      expect(result.ok).toBe(false);
      expect(result.blockedAt).toBe(2);
      expect(result.apply).toBeUndefined();
      expect(fs.readFileSync(path.join(projectRoot(), file), "utf8")).toBe(HTML_WITH_TARGET);
    });

    and(/^事件流包含 cage\.check 且第 (\d+) 道 ok=false$/, (id: string) => {
      const events = getEvents(projectId);
      const check = events.find(
        (event) => event.type === "cage.check" && event.payload.id === Number(id)
      );
      expect(check).toBeTruthy();
      expect(check?.payload.ok).toBe(false);
      expect(events.some((event) => event.type === "cage.blocked")).toBe(true);
      expect(events.some((event) => event.type === "ai.patch.applied")).toBe(false);
    });
  });
});

function await0(): Awaited<ReturnType<typeof runCageWithRetry>> {
  return {
    patch: null,
    checks: [],
    attempts: 0,
    needsRetry: true
  };
}
