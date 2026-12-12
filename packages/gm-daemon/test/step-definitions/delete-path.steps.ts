import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { platformProject } from "../../../../packages/gm-flow-runtime/src/index";
const newGameRun = platformProject.run;
import { cageAndApply, makePatch } from "../../src/cage";
import { workCreate } from "../../src/work";
import { makeContext, startTestDaemon, type TestDaemon } from "../helpers";

const feature = loadFeature(path.join(__dirname, "..", "features", "delete-path.feature"));

let api: TestDaemon | null = null;
let created: { runId: string; baseDir: string } | null = null;
let code = "";
let message = "";

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
  created = null;
});

defineFeature(feature, (test) => {
  test("只声明 index.html 的 patch 不能夹带 README.md 删除", ({ given, when, then, and }) => {
    given(/^一个含 README\.md 的真实项目 "([^"]+)"$/, async (id: string) => {
      api = await startTestDaemon();
      await newGameRun(makeContext(api, { id, name: id, requirement: "x" }));
      expect(fs.existsSync(path.join(api.projectsDir, id, "README.md"))).toBe(true);
      created = workCreate({ projectId: id });
    });

    when(
      /^只在副本里删除 README\.md 并提交只声明 index\.html 的 patch$/,
      async () => {
        fs.rmSync(path.join(created!.baseDir, "README.md"), { force: true });
        const html = fs.readFileSync(path.join(created!.baseDir, "index.html"), "utf8");
        try {
          await cageAndApply({
            projectId: "demo",
            runId: created!.runId,
            spec: {
              scope: ["index.html"],
              mechanismPaths: [],
              dependenciesLocked: true,
              mustTouch: ["index.html"],
              runtime: { path: "index.html", selector: "body" }
            },
            patch: makePatch({ "index.html": `${html}\n<!-- scoped change -->\n` })
          });
        } catch (err) {
          code = (err as { code?: string }).code ?? "";
          message = err instanceof Error ? err.message : String(err);
        }
      }
    );

    then(/^应返回 (E_[A-Z_]+)$/, (expected: string) => {
      expect(code).toBe(expected);
    });

    and(/^错误信息应包含 README\.md$/, () => {
      expect(message).toContain("README.md");
    });

    and(/^真实项目仍保留 README\.md$/, () => {
      expect(fs.existsSync(path.join(api!.projectsDir, "demo", "README.md"))).toBe(true);
    });
  });
});
