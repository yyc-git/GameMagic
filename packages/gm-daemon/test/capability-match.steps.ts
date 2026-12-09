import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { run as newGameRun } from "../../../platform-modules/flow-new-game/src/index";
import { run as aiEditRun } from "../../../platform-modules/flow-ai-edit/src/index";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(
  path.join(__dirname, "..", "..", "..", "specs", "capability-match.feature")
);

let api: TestDaemon | null = null;
let result: any = null;

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
});

function workRoot(): string {
  return path.join(api!.projectsDir, "demo", ".gamemagic", "work");
}

function ctx(): ReturnType<typeof makeContext> {
  return makeContext(api!, { id: "demo", name: "demo", requirement: "x" });
}

defineFeature(feature, (test) => {
  test("模糊请求被拒并给出能力清单", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动并有项目 "([^"]+)"$/, async (id: string) => {
      api = await startTestDaemon();
      await newGameRun(makeContext(api, { id, name: id, requirement: "x" }));
    });

    when(/^通过 flow-ai-edit 输入 "([^"]+)"$/, async (prompt: string) => {
      result = await aiEditRun(ctx(), prompt);
    });

    then(/^返回 (E_[A-Z_]+)$/, (code: string) => {
      expect(result.ok).toBe(false);
      expect(result.classification).toBe(code);
    });

    and(/^错误信息包含 "([^"]+)"$/, (text: string) => {
      expect(result.error).toContain(text);
    });

    and(/^未创建任何 work 副本$/, () => {
      expect(!fs.existsSync(workRoot()) || fs.readdirSync(workRoot()).length === 0).toBe(true);
    });
  });

  test("缺少文字参数被拒", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动并有项目 "([^"]+)"$/, async (id: string) => {
      api = await startTestDaemon();
      await newGameRun(makeContext(api, { id, name: id, requirement: "x" }));
    });

    when(/^通过 flow-ai-edit 输入 "([^"]+)"$/, async (prompt: string) => {
      result = await aiEditRun(ctx(), prompt);
    });

    then(/^返回 (E_[A-Z_]+)$/, (code: string) => {
      expect(result.ok).toBe(false);
      expect(result.classification).toBe(code);
    });

    and(/^提示应说明要加什么文字$/, () => {
      expect(result.hint).toBe("请说明要加什么文字");
    });
  });
});
