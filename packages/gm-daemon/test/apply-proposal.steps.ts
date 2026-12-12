import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { platformEdit, platformProject } from "../../../packages/gm-flow-runtime/src/index";
const newGameRun = platformProject.run;
const aiEditApply = platformEdit.apply;
const aiEditApplyProposal = platformEdit.applyProposal;
const aiEditRun = platformEdit.run;
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "apply-proposal.feature"));

let api: TestDaemon | null = null;

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
});

function projectDir(): string {
  return path.join(api!.projectsDir, "demo");
}

function ctx(): ReturnType<typeof makeContext> {
  return makeContext(api!, { id: "demo", name: "演示项目", requirement: "一个方块跳跃游戏" });
}

function workRoot(): string {
  return path.join(projectDir(), ".gamemagic", "work");
}

defineFeature(feature, (test) => {
  test("提案确认只改 index.html 的 gm-desc 节点，并走完 mustTouch", ({ given, when, then, and }) => {
    let fuzzy: any;
    let matched: any;
    let generated: any;
    let removeMatched: any;
    let removed: any;

    given(/^一个可运行的项目 "([^"]+)"$/, async (id: string) => {
      api = await startTestDaemon();
      await newGameRun(makeContext(api, { id, name: "演示项目", requirement: "一个方块跳跃游戏" }));
    });

    when(/^输入模糊需求 "([^"]+)"$/, async (prompt: string) => {
      fuzzy = await aiEditRun(ctx(), prompt);
    });

    then(/^返回 (E_[A-Z_]+) 且未创建副本$/, (code: string) => {
      expect(fuzzy.ok).toBe(false);
      expect(fuzzy.classification).toBe(code);
      expect(fuzzy.error).toContain("当前只支持");
      expect(!fs.existsSync(workRoot()) || fs.readdirSync(workRoot()).length === 0).toBe(true);
    });

    when(/^输入加文字需求 "([^"]+)"$/, async (prompt: string) => {
      matched = await aiEditRun(ctx(), prompt);
    });

    then(/^匹配到能力 ([\w-]+) 且参数 text 为 "([^"]+)"$/, (capabilityId: string, text: string) => {
      expect(matched.ok).toBe(true);
      expect(matched.proposal?.capabilityId).toBe(capabilityId);
      expect(matched.proposal?.params.text).toBe(text);
    });

    when(/^确认执行第一个提案$/, async () => {
      generated = await aiEditApplyProposal(ctx(), matched.proposal);
      expect(generated.ok).toBe(true);
    });

    then(/^第一个 diff 只包含 index\.html 且新增 (\d+) 行、删除 (\d+) 行$/, (adds: string, dels: string) => {
      expect(generated.diff?.files.map((file: { path: string }) => file.path)).toEqual(["index.html"]);
      expect(generated.diff?.files[0]?.additions).toBe(Number(adds));
      expect(generated.diff?.files[0]?.deletions).toBe(Number(dels));
    });

    and(/^第一个 diff 预览包含 data-gm-ai="added" 与 "([^"]+)"$/, (text: string) => {
      expect(generated.diff?.files[0]?.unified).toContain('data-gm-ai="added"');
      expect(generated.diff?.files[0]?.unified).toContain(text);
    });

    when(/^应用第一个改动$/, async () => {
      const applied = await aiEditApply(ctx(), generated.runId as string);
      expect(applied.ok).toBe(true);
      expect(applied.blockedAt ?? undefined).toBeUndefined();
    });

    then(/^项目 index\.html 含 data-gm-ai="added" 的 div 且内容为 "([^"]+)"$/, (text: string) => {
      const html = fs.readFileSync(path.join(projectDir(), "index.html"), "utf8");
      expect(html).toContain(`<div class="gm-desc" data-gm-ai="added">${text}</div>`);
    });

    when(/^输入删除需求 "([^"]+)"$/, async (prompt: string) => {
      removeMatched = await aiEditRun(ctx(), prompt);
    });

    then(/^匹配到能力 ([\w-]+)$/, (capabilityId: string) => {
      expect(removeMatched.ok).toBe(true);
      expect(removeMatched.proposal?.capabilityId).toBe(capabilityId);
    });

    when(/^确认执行第二个提案$/, async () => {
      removed = await aiEditApplyProposal(ctx(), removeMatched.proposal);
      expect(removed.ok).toBe(true);
    });

    then(/^第二个 diff 只包含 index\.html 且删除 (\d+) 行、新增 (\d+) 行$/, (dels: string, adds: string) => {
      expect(removed.diff?.files.map((file: { path: string }) => file.path)).toEqual(["index.html"]);
      expect(removed.diff?.files[0]?.deletions).toBe(Number(dels));
      expect(removed.diff?.files[0]?.additions).toBe(Number(adds));
    });

    when(/^应用第二个改动$/, async () => {
      const applied = await aiEditApply(ctx(), removed.runId as string);
      expect(applied.ok).toBe(true);
    });

    then(/^项目 index\.html 不再含 data-gm-ai="added"$/, () => {
      const html = fs.readFileSync(path.join(projectDir(), "index.html"), "utf8");
      expect(html).not.toContain('data-gm-ai="added"');
    });
  });
});
