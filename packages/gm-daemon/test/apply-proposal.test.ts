import * as fs from "node:fs";
import * as path from "node:path";
import { run as newGameRun } from "../../../platform-modules/flow-new-game/src/index";
import {
  apply as aiEditApply,
  applyProposal as aiEditApplyProposal,
  run as aiEditRun
} from "../../../platform-modules/flow-ai-edit/src/index";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

let api: TestDaemon;

afterEach(async () => {
  if (api) {
    await api.close();
  }
});

test("提案确认只改 index.html 的 gm-desc 节点，并走完 mustTouch", async () => {
  api = await startTestDaemon();
  const project = { id: "demo", name: "演示项目", requirement: "一个方块跳跃游戏" };
  const ctx = makeContext(api, project);
  await newGameRun(ctx);

  const workRoot = path.join(api.projectsDir, "demo", ".gamemagic", "work");
  const fuzzy = await aiEditRun(ctx, "把背景改成深空星空");
  expect(fuzzy.ok).toBe(false);
  expect(fuzzy.classification).toBe("E_CAPABILITY_UNMATCHED");
  expect(fuzzy.error).toContain("当前只支持");
  expect(!fs.existsSync(workRoot) || fs.readdirSync(workRoot).length === 0).toBe(true);

  const matched = await aiEditRun(ctx, '在页面加一句"你好世界"');
  expect(matched.ok).toBe(true);
  expect(matched.proposal?.capabilityId).toBe("add-index-text");
  expect(matched.proposal?.params.text).toBe("你好世界");

  const generated = await aiEditApplyProposal(ctx, matched.proposal as NonNullable<typeof matched.proposal>);
  expect(generated.ok).toBe(true);
  expect(generated.diff?.files.map((file) => file.path)).toEqual(["index.html"]);
  const addDiff = generated.diff?.files[0];
  expect(addDiff?.additions).toBe(1);
  expect(addDiff?.deletions).toBe(0);
  expect(addDiff?.unified).toContain('data-gm-ai="added"');
  expect(addDiff?.unified).toContain("你好世界");

  const applied = await aiEditApply(ctx, generated.runId as string);
  expect(applied.ok).toBe(true);
  expect(applied.blockedAt ?? undefined).toBeUndefined();
  const appliedHtml = fs.readFileSync(path.join(api.projectsDir, "demo", "index.html"), "utf8");
  expect(appliedHtml).toContain('<div class="gm-desc" data-gm-ai="added">你好世界</div>');

  const removeMatched = await aiEditRun(ctx, "删除已增加的文字");
  expect(removeMatched.ok).toBe(true);
  expect(removeMatched.proposal?.capabilityId).toBe("remove-index-text");
  const removed = await aiEditApplyProposal(ctx, removeMatched.proposal as NonNullable<typeof removeMatched.proposal>);
  expect(removed.ok).toBe(true);
  expect(removed.diff?.files.map((file) => file.path)).toEqual(["index.html"]);
  const removeDiff = removed.diff?.files[0];
  expect(removeDiff?.deletions).toBe(1);
  expect(removeDiff?.additions).toBe(0);

  const removedApplied = await aiEditApply(ctx, removed.runId as string);
  expect(removedApplied.ok).toBe(true);
  const finalHtml = fs.readFileSync(path.join(api.projectsDir, "demo", "index.html"), "utf8");
  expect(finalHtml).not.toContain("data-gm-ai=\"added\"");
});
