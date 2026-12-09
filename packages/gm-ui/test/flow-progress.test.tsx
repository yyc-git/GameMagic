import { fireEvent, render, screen } from "@testing-library/react";
import type { GmEvent } from "gm-protocol";
import { ProjectDetailPanel } from "../src/components";

function event(seq: number, type: GmEvent["type"], payload: Record<string, unknown> = {}): GmEvent {
  return {
    seq,
    v: 1,
    ts: "2026-01-01T00:00:00.000Z",
    actor: "test",
    type,
    payload
  };
}

const events: GmEvent[] = [
  event(1, "task.started", { flow: "new", steps: ["create-dir"] }),
  event(2, "step.done", { step: "create-dir" }),
  event(3, "step.done", { step: "copy-template" }),
  event(4, "step.done", { step: "snapshot-init" }),
  event(5, "step.done", { step: "replace-requirement" }),
  event(6, "step.done", { step: "init-meta" }),
  event(7, "step.done", { step: "snapshot" }),
  event(8, "project.created", { name: "demo" }),
  event(9, "task.done", {}),
  event(10, "ai.run.started", { runId: "r1" }),
  event(11, "ai.patch.ready", { runId: "r1", files: ["index.html"] }),
  ...[1, 2, 3, 4, 5, 6, 7].map((id) =>
    event(11 + id, "cage.check", {
      id,
      key: `cage.check.${id}`,
      name: ["", "结构", "范围", "机制", "依赖", "类型", "运行", "测试"][id],
      ok: true,
      skipped: false,
      detail: "internal-only-detail"
    })
  ),
  event(19, "cage.passed", { checks: [] }),
  event(20, "ai.patch.applied", { files: ["index.html"], fileCount: 1 })
];

const expectedSequence = [
  "正在开始…",
  "正在创建安全副本…",
  "正在准备项目文件…",
  "正在记录可撤销点…",
  "正在写入项目信息…",
  "正在初始化项目…",
  "正在记录可撤销点…",
  "项目已创建",
  "已完成",
  "AI 正在按模板修改页面…",
  "已生成改动，等待确认",
  "检查 1/7：结构 ✓",
  "检查 2/7：范围 ✓",
  "检查 3/7：机制 ✓",
  "检查 4/7：依赖 ✓",
  "检查 5/7：类型 ✓",
  "检查 6/7：运行 ✓",
  "检查 7/7：测试 ✓",
  "安全检查全部通过",
  "已应用到项目"
];

test("流程主面板只显示加工后的中文文案序列", () => {
  const view = render(<ProjectDetailPanel task={undefined} events={events} onUndo={() => undefined} onRedo={() => undefined} />);
  const labels = Array.from(view.container.querySelectorAll(".flow-label")).map(
    (node) => node.textContent
  );
  expect(labels).toEqual(expectedSequence);
});

test("流程主面板不出现内部事件名 / step id / 错误码", () => {
  const view = render(<ProjectDetailPanel task={undefined} events={events} onUndo={() => undefined} onRedo={() => undefined} />);
  const text = view.container.textContent ?? "";
  expect(text).not.toContain("task.");
  expect(text).not.toContain("step.");
  expect(text).not.toContain("create-dir");
  expect(text).not.toContain("cage.check");
  expect(text).not.toContain("E_");
  expect(text).not.toContain("internal-only-detail");
});

test("技术细节默认隐藏，点击后才出现原始事件", () => {
  const view = render(<ProjectDetailPanel task={undefined} events={events} onUndo={() => undefined} onRedo={() => undefined} />);
  expect(screen.queryByTestId("flow-technical")).toBeNull();
  fireEvent.click(screen.getByTestId("toggle-technical"));
  const technical = screen.getByTestId("flow-technical");
  expect(technical.textContent).toContain("task.started");
  expect(technical.textContent).toContain("create-dir");
  expect(technical.textContent).toContain("cage.check");
  expect(view.container.textContent ?? "").not.toContain("E_");
});

test("失败事件显示可读原因且原始错误码留在技术细节", () => {
  const failed = [
    event(1, "ai.patch.failed", {
      reason: "E_CAGE_REQUIRED",
      detail: "E_CAGE_REQUIRED: internal"
    })
  ];
  const view = render(<ProjectDetailPanel task={undefined} events={failed} onUndo={() => undefined} onRedo={() => undefined} />);
  expect(screen.getByText("未能完成：改动范围不合规，已被拦下")).toBeInTheDocument();
  expect(view.container.textContent ?? "").not.toContain("E_CAGE_REQUIRED");
  fireEvent.click(screen.getByTestId("toggle-technical"));
  expect(screen.getByTestId("flow-technical").textContent).toContain("E_CAGE_REQUIRED");
});
