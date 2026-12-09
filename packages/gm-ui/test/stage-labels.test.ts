import {
  CAGE_CHECK_NAMES,
  humanizeError,
  humanizeEvent,
  humanizeStage,
  technicalLine
} from "../src/stage-labels";

test("create-dir / work.create 显示为正在创建安全副本", () => {
  expect(humanizeStage({ step: "create-dir" }).label).toBe("正在创建安全副本…");
  expect(humanizeStage({ step: "work.create" }).label).toBe("正在创建安全副本…");
  expect(humanizeStage({ step: "create-dir" }).tone).toBe("run");
});

test("copy-template 显示为正在准备项目文件", () => {
  expect(humanizeStage({ step: "copy-template" }).label).toBe("正在准备项目文件…");
  expect(humanizeStage({ step: "copy-template" }).tone).toBe("run");
});

test("snapshot-init / snapshot 显示为正在记录可撤销点", () => {
  expect(humanizeStage({ step: "snapshot-init" }).label).toBe("正在记录可撤销点…");
  expect(humanizeStage({ step: "snapshot" }).label).toBe("正在记录可撤销点…");
});

test("replace-requirement 显示为正在写入项目信息", () => {
  expect(humanizeStage({ step: "replace-requirement" }).label).toBe("正在写入项目信息…");
});

test("init-meta 显示为正在初始化项目", () => {
  expect(humanizeStage({ step: "init-meta" }).label).toBe("正在初始化项目…");
});

test("hermes.run / ai.run.started 显示为 AI 正在按模板修改页面", () => {
  expect(humanizeStage({ step: "hermes.run" }).label).toBe("AI 正在按模板修改页面…");
  expect(humanizeStage({ type: "ai.run.started" }).label).toBe("AI 正在按模板修改页面…");
  expect(humanizeStage({ type: "ai.run.started" }).tone).toBe("run");
});

test("笼子七道中文名与 cage.ts 一致", () => {
  expect(CAGE_CHECK_NAMES[1]).toBe("结构");
  expect(CAGE_CHECK_NAMES[2]).toBe("范围");
  expect(CAGE_CHECK_NAMES[3]).toBe("机制");
  expect(CAGE_CHECK_NAMES[4]).toBe("依赖");
  expect(CAGE_CHECK_NAMES[5]).toBe("类型");
  expect(CAGE_CHECK_NAMES[6]).toBe("运行");
  expect(CAGE_CHECK_NAMES[7]).toBe("测试");
});

test("笼子第 N 道通过显示检查 N/7 且 tone 为 ok", () => {
  const gate = humanizeStage({ type: "cage.check", checkId: 2, ok: true });
  expect(gate.label).toBe("检查 2/7：范围 ✓");
  expect(gate.tone).toBe("ok");
  const last = humanizeStage({ type: "cage.check", checkId: 7, ok: true });
  expect(last.label).toBe("检查 7/7：测试 ✓");
});

test("笼子被跳过显示 warn，失败显示 fail", () => {
  expect(humanizeStage({ type: "cage.check", checkId: 7, ok: true, skipped: true }).tone).toBe(
    "warn"
  );
  const failed = humanizeStage({ type: "cage.check", checkId: 2, ok: false });
  expect(failed.tone).toBe("fail");
  expect(failed.label).toBe("检查 2/7：范围 ✗");
});

test("work.apply / ai.patch.applied 显示为已应用到项目", () => {
  expect(humanizeStage({ step: "work.apply" }).label).toBe("已应用到项目");
  expect(humanizeStage({ type: "ai.patch.applied" }).label).toBe("已应用到项目");
  expect(humanizeStage({ type: "ai.patch.applied" }).tone).toBe("ok");
});

test("work.discard / ai.patch.discarded 显示为已丢弃本次改动", () => {
  expect(humanizeStage({ step: "work.discard" }).label).toBe("已丢弃本次改动");
  expect(humanizeStage({ type: "ai.patch.discarded" }).label).toBe("已丢弃本次改动");
});

test("run.started 显示为游戏已启动", () => {
  const item = humanizeStage({ type: "run.started" });
  expect(item.label).toBe("游戏已启动");
  expect(item.tone).toBe("ok");
});

test("deploy.started / deploy.done 映射正确", () => {
  expect(humanizeStage({ type: "deploy.started" }).label).toBe("正在部署…");
  expect(humanizeStage({ type: "deploy.started" }).tone).toBe("run");
  expect(humanizeStage({ type: "deploy.done" }).label).toBe("部署完成");
  expect(humanizeStage({ type: "deploy.done" }).tone).toBe("ok");
});

test("task.undo / task.redo 显示为已撤销 / 已重做", () => {
  expect(humanizeStage({ type: "task.undo" }).label).toBe("已撤销");
  expect(humanizeStage({ type: "task.redo" }).label).toBe("已重做");
});

test("归一化阶段 analyze/plan/edit/verify/done 都有产品文案与 tone", () => {
  expect(humanizeStage({ stage: "analyze" }).tone).toBe("run");
  expect(humanizeStage({ stage: "plan" }).tone).toBe("run");
  expect(humanizeStage({ stage: "edit" }).label).toBe("AI 正在按模板修改页面…");
  expect(humanizeStage({ stage: "verify" }).tone).toBe("run");
  expect(humanizeStage({ stage: "done" }).tone).toBe("ok");
});

test("冻结已知错误码为可读原因", () => {
  expect(humanizeError("E_CAPABILITY_UNMATCHED")).toBe(
    "这个需求还做不到。当前支持：①在页面增加一段描述文字 ②删除已增加的文字"
  );
  expect(humanizeError("E_CAPABILITY_PARAM_MISSING")).toBe("请说明要加什么文字");
  expect(humanizeError("E_CONFLICT")).toBe("本次改动有冲突，请重试");
  expect(humanizeError("E_CAGE_REQUIRED")).toBe("改动范围不合规，已被拦下");
  expect(humanizeError("hermes_missing")).toBe("AI 助手未就绪，请稍后重试");
});

test("未知错误码使用通用兜底且不泄露原始码", () => {
  const message = humanizeError("E_SOMETHING_NEW", "E_SOMETHING_NEW: boom");
  expect(message).toBe("操作未完成，请重试");
  expect(message).not.toContain("E_SOMETHING_NEW");
});

test("错误码嵌在原始消息中也能识别", () => {
  expect(humanizeError("", "rpc E_CONFLICT: file changed")).toBe("本次改动有冲突，请重试");
});

test("humanizeEvent 从事件 payload 提取 step 与笼子道次", () => {
  expect(humanizeEvent({ type: "step.done", payload: { step: "copy-template" } }).label).toBe(
    "正在准备项目文件…"
  );
  const gate = humanizeEvent({
    type: "cage.check",
    payload: { id: 3, name: "机制", ok: true, skipped: false }
  });
  expect(gate.label).toBe("检查 3/7：机制 ✓");
  expect(gate.tone).toBe("ok");
});

test("ai.run.failed 带分类时显示未能完成与可读原因", () => {
  const failed = humanizeEvent({
    type: "ai.run.failed",
    payload: { reason: "timeout" }
  });
  expect(failed.label).toBe("未能完成：AI 处理超时，请稍后重试");
  expect(failed.tone).toBe("fail");
  const unknown = humanizeEvent({
    type: "ai.run.failed",
    payload: { reason: "E_UNKNOWN_X" }
  });
  expect(unknown.label).toBe("未能完成：操作未完成，请重试");
  expect(unknown.label).not.toContain("E_UNKNOWN_X");
});

test("技术细节剔除 reasoning / tool / prompt 原文", () => {
  const line = technicalLine({
    seq: 9,
    type: "ai.run.started",
    payload: {
      runId: "r1",
      prompt: "秘密提示词",
      reasoning: "hermes 的思考",
      toolCalls: [{ name: "file_write" }],
      nested: { content: "原始内容", ok: true }
    }
  });
  expect(line).toContain("ai.run.started");
  expect(line).toContain("r1");
  expect(line).not.toContain("秘密提示词");
  expect(line).not.toContain("hermes 的思考");
  expect(line).not.toContain("file_write");
  expect(line).not.toContain("原始内容");
});
