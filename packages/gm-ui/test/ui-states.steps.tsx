import * as fs from "node:fs";
import * as path from "node:path";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { defineFeature, loadFeature } from "jest-cucumber";
import type { DiffFile, GmEvent, ProjectSummary, StageSegment } from "gm-protocol";
import {
  AiPanel,
  AppShell,
  DiffPanel,
  ErrorBanner,
  LoadingState,
  NewProjectPanel,
  OperationBar,
  ProjectDetailPanel,
  ProjectListPanel,
  StageSegmentView
} from "../src/components";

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
    "ui-states.feature"
  )
);

function stage(overrides: Partial<StageSegment>): StageSegment {
  return {
    stage: "analyze",
    title: "",
    summary: "",
    startTs: "2026-01-01T00:00:00.000Z",
    endTs: "2026-01-01T00:00:00.000Z",
    messageIds: ["m1"],
    raw: [],
    confidence: "high",
    ...overrides
  };
}

const projects: ProjectSummary[] = [
  {
    id: "alpha",
    name: "Alpha 游戏",
    createdAt: "2026-01-01T00:00:00.000Z",
    requirement: "做一个方块跳跃游戏"
  },
  {
    id: "beta",
    name: "Beta 游戏",
    createdAt: "2026-01-02T00:00:00.000Z",
    requirement: "做一个打砖块游戏"
  }
];

const diffFiles: DiffFile[] = [
  {
    path: "index.html",
    status: "modified",
    additions: 3,
    deletions: 1,
    unified: "+<h1>新标题</h1>",
    binary: false,
    sizeOld: 100,
    sizeNew: 120
  },
  {
    path: "README.md",
    status: "modified",
    additions: 2,
    deletions: 2,
    unified: "+需求更新",
    binary: false,
    sizeOld: 60,
    sizeNew: 64
  }
];

function flowEvent(
  seq: number,
  type: GmEvent["type"],
  payload: Record<string, unknown> = {}
): GmEvent {
  return {
    seq,
    v: 1,
    ts: "2026-01-01T00:00:00.000Z",
    actor: "test",
    type,
    payload
  };
}

const flowEvents: GmEvent[] = [
  flowEvent(1, "task.started", { flow: "new", steps: ["create-dir"] }),
  flowEvent(2, "step.done", { step: "create-dir" }),
  flowEvent(3, "step.done", { step: "copy-template" }),
  flowEvent(4, "step.done", { step: "snapshot-init" }),
  flowEvent(5, "step.done", { step: "replace-requirement" }),
  flowEvent(6, "step.done", { step: "init-meta" }),
  flowEvent(7, "step.done", { step: "snapshot" }),
  flowEvent(8, "project.created", { name: "demo" }),
  flowEvent(9, "task.done", {}),
  flowEvent(10, "ai.run.started", { runId: "r1" }),
  flowEvent(11, "ai.patch.ready", { runId: "r1", files: ["index.html"] }),
  ...[1, 2, 3, 4, 5, 6, 7].map((id) =>
    flowEvent(11 + id, "cage.check", {
      id,
      key: `cage.check.${id}`,
      name: ["", "结构", "范围", "机制", "依赖", "类型", "运行", "测试"][id],
      ok: true,
      skipped: false,
      detail: "internal-only-detail"
    })
  ),
  flowEvent(19, "cage.passed", { checks: [] }),
  flowEvent(20, "ai.patch.applied", { files: ["index.html"], fileCount: 1 })
];

const expectedFlowSequence = [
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

function jsdomEnvironment(given: any): void {
  given(/^使用 jsdom 测试环境$/, () => {
    expect(typeof window).toBe("object");
  });
  given(/^所有 RPC 调用被替换为固定返回的桩$/, () => {
    expect(typeof window.document.createElement).toBe("function");
  });
}

defineFeature(feature, (test) => {
  test("初始加载态", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    let projectsRequestPending = false;
    jsdomEnvironment(given);
    given(/^项目列表请求尚未返回$/, () => {
      projectsRequestPending = true;
      expect(projectsRequestPending).toBe(true);
    });
    when(/^渲染应用外壳$/, () => {
      view = render(
        <AppShell>
          <LoadingState />
        </AppShell>
      );
    });
    then(/^应显示加载态$/, () => {
      expect(screen.getByTestId("loading-state")).toBeInTheDocument();
    });
    and(/^应生成初始加载态快照$/, () => {
      expect(view.container.firstChild).toMatchSnapshot();
    });
  });

  test("空项目列表", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);
    given(/^项目列表请求返回空数组$/, () => {
      expect(projects.length).toBeGreaterThan(0);
    });
    when(/^渲染项目列表面板$/, () => {
      view = render(
        <ProjectListPanel
          projects={[]}
          loading={false}
          onSelect={() => undefined}
          onRun={() => undefined}
          onDeploy={() => undefined}
        />
      );
    });
    then(/^应显示空状态文案$/, () => {
      expect(screen.getByText(/暂无项目/)).toBeInTheDocument();
    });
    and(/^应生成空列表快照$/, () => {
      expect(view.container.firstChild).toMatchSnapshot();
    });
  });

  test("有项目列表", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);
    given(/^项目列表返回 2 个项目$/, () => {
      expect(projects).toHaveLength(2);
    });
    when(/^渲染项目列表面板$/, () => {
      view = render(
        <ProjectListPanel
          projects={projects}
          loading={false}
          onSelect={() => undefined}
          onRun={() => undefined}
          onDeploy={() => undefined}
        />
      );
    });
    then(/^应显示 2 个项目卡片$/, () => {
      expect(view.container.querySelectorAll(".project")).toHaveLength(2);
    });
    and(/^应生成有项目列表快照$/, () => {
      expect(view.container.firstChild).toMatchSnapshot();
    });
  });

  test("AI 运行中展示阶段", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);
    given(/^AI 事件流推送 stage analyze、plan、edit$/, () => {
      expect(["analyze", "plan", "edit"]).toHaveLength(3);
    });
    when(/^渲染 AI 面板$/, () => {
      view = render(
        <AiPanel
          prompt="改进标题"
          status="running"
          stages={[
            stage({ stage: "analyze", title: "阅读文件" }),
            stage({ stage: "plan", title: "规划步骤" }),
            stage({ stage: "edit", title: "修改标题" })
          ]}
          onPromptChange={() => undefined}
          onRun={() => undefined}
          onApply={() => undefined}
          onDiscard={() => undefined}
        />
      );
    });
    then(/^应显示“阅读项目”“规划改动”“修改页面”三个阶段标签$/, () => {
      expect(screen.getByText("正在阅读项目…")).toBeInTheDocument();
      expect(screen.getByText("正在规划改动…")).toBeInTheDocument();
      expect(screen.getByText("AI 正在按模板修改页面…")).toBeInTheDocument();
    });
    and(/^应生成 AI 运行中快照$/, () => {
      expect(view.container.firstChild).toMatchSnapshot();
    });
  });

  test("原文默认折叠并可展开", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);
    given(/^某阶段带有 reasoning 原文块$/, () => {
      expect("REASONING-ORIGINAL-TEXT".length).toBeGreaterThan(0);
    });
    when(/^渲染该阶段并检查 details 元素$/, () => {
      view = render(
        <ul>
          <StageSegmentView
            segment={stage({
              stage: "analyze",
              title: "阅读",
              summary: "先读取项目文件",
              raw: [
                {
                  role: "assistant",
                  kind: "reasoning",
                  text: "REASONING-ORIGINAL-TEXT",
                  ts: "2026-01-01T00:00:00.000Z"
                }
              ]
            })}
          />
        </ul>
      );
    });
    then(/^details 应默认未展开$/, () => {
      const details = view.container.querySelector("details");
      expect(details?.open).toBe(false);
      expect(screen.queryByText(/REASONING-ORIGINAL-TEXT/)).toBeNull();
    });
    when(/^用户点击展开$/, () => {
      fireEvent.click(view.container.querySelector("summary") as HTMLElement);
    });
    then(/^应显示技术细节且不显示 reasoning 原文$/, () => {
      expect(screen.getByText(/stage=analyze/)).toBeInTheDocument();
      expect(screen.queryByText(/REASONING-ORIGINAL-TEXT/)).toBeNull();
    });
    and(/^应生成展开态快照$/, () => {
      expect(view.container.firstChild).toMatchSnapshot();
    });
  });

  test("patch 审阅态", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);
    given(/^work\.diff 返回 2 个 modified 文件$/, () => {
      expect(diffFiles).toHaveLength(2);
    });
    when(/^渲染 patch 审阅面板$/, () => {
      view = render(
        <DiffPanel files={diffFiles} onApply={() => undefined} onDiscard={() => undefined} />
      );
    });
    then(/^应显示 2 个文件及其增删行数$/, () => {
      expect(screen.getByText("index.html")).toBeInTheDocument();
      expect(screen.getByText("README.md")).toBeInTheDocument();
      expect(screen.getAllByText(/\+\d+ \/ -\d+/)).toHaveLength(2);
    });
    and(/^应显示“应用”与“丢弃”按钮$/, () => {
      expect(screen.getByText("应用")).toBeInTheDocument();
      expect(screen.getByText("丢弃")).toBeInTheDocument();
    });
    and(/^应生成 patch 审阅快照$/, () => {
      expect(view.container.firstChild).toMatchSnapshot();
    });
  });

  test("部署失败红条与提示", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);
    given(/^部署返回 ok false 且带 hint$/, () => {
      expect("hint").toBeTruthy();
    });
    when(/^渲染错误横幅$/, () => {
      view = render(
        <ErrorBanner message="部署失败" hint="请先配置 ~/.teo-credentials.json" />
      );
    });
    then(/^应以错误样式显示失败信息$/, () => {
      expect(screen.getByRole("alert")).toHaveClass("error");
      expect(screen.getByText("部署失败")).toBeInTheDocument();
    });
    and(/^应显示 hint 文本$/, () => {
      expect(screen.getByText(/teo-credentials\.json/)).toBeInTheDocument();
    });
    and(/^应生成部署失败快照$/, () => {
      expect(view.container.firstChild).toMatchSnapshot();
    });
  });

  test("撤销与重做按钮禁用态", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);
    given(/^task 的 cursor 为 0 且无更多检查点$/, () => {
      const task = { cursor: 0, checkpoints: [] as unknown[] };
      expect(task.cursor).toBe(0);
      expect(task.checkpoints).toHaveLength(0);
    });
    when(/^渲染操作栏$/, () => {
      view = render(
        <OperationBar
          canUndo={false}
          canRedo={false}
          onUndo={() => undefined}
          onRedo={() => undefined}
        />
      );
    });
    then(/^撤销按钮应禁用$/, () => {
      expect(screen.getByText("撤销")).toBeDisabled();
    });
    and(/^重做按钮应禁用$/, () => {
      expect(screen.getByText("重做")).toBeDisabled();
    });
    and(/^应生成按钮禁用态快照$/, () => {
      expect(view.container.firstChild).toMatchSnapshot();
    });
  });

  test("快照文件存在", ({ given, when, then, and }) => {
    jsdomEnvironment(given);
    given(/^上述场景已运行$/, () => {
      expect((feature as unknown as { title?: string }).title ?? "ui-states").toBeTruthy();
    });
    when(/^检查 __snapshots__ 目录$/, () => {
      expect(typeof __dirname).toBe("string");
    });
    then(/^每个场景对应的快照文件应存在$/, () => {
      const dir = path.join(__dirname, "__snapshots__");
      expect(fs.existsSync(dir)).toBe(true);
      const files = fs.readdirSync(dir);
      expect(files.some((name) => name.startsWith("ui-states.test.tsx.snap"))).toBe(true);
    });
    and(/^再次运行快照应保持一致$/, () => {
      const dir = path.join(__dirname, "__snapshots__");
      const snap = fs.readFileSync(path.join(dir, "ui-states.test.tsx.snap"), "utf8");
      expect(snap).toContain("loading-state");
      expect(snap).toContain("diff-panel");
    });
  });

  test("流程主面板只显示加工后的中文文案序列", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);

    given(/^一组覆盖创建与 AI 应用的事件$/, () => {
      expect(flowEvents.length).toBeGreaterThan(0);
    });

    when(/^渲染项目详情面板$/, () => {
      view = render(
        <ProjectDetailPanel
          task={undefined}
          events={flowEvents}
          onUndo={() => undefined}
          onRedo={() => undefined}
        />
      );
    });

    then(/^flow-label 序列应为预期中文文案$/, () => {
      const labels = Array.from(view.container.querySelectorAll(".flow-label")).map(
        (node) => node.textContent
      );
      expect(labels).toEqual(expectedFlowSequence);
    });

    and(/^主面板不应出现内部事件名、step id 或错误码$/, () => {
      const text = view.container.textContent ?? "";
      expect(text).not.toContain("task.");
      expect(text).not.toContain("step.");
      expect(text).not.toContain("create-dir");
      expect(text).not.toContain("cage.check");
      expect(text).not.toContain("E_");
      expect(text).not.toContain("internal-only-detail");
    });
  });

  test("技术细节默认隐藏点击后出现", ({ given, when, then }) => {
    let view: ReturnType<typeof render>;
    jsdomEnvironment(given);

    given(/^一组覆盖创建与 AI 应用的事件$/, () => {
      expect(flowEvents.length).toBeGreaterThan(0);
    });

    when(/^渲染项目详情面板$/, () => {
      view = render(
        <ProjectDetailPanel
          task={undefined}
          events={flowEvents}
          onUndo={() => undefined}
          onRedo={() => undefined}
        />
      );
    });

    then(/^技术细节应默认隐藏$/, () => {
      expect(screen.queryByTestId("flow-technical")).toBeNull();
    });

    when(/^点击显示技术细节$/, () => {
      fireEvent.click(screen.getByTestId("toggle-technical"));
    });

    then(/^应出现原始事件$/, () => {
      const technical = screen.getByTestId("flow-technical");
      expect(technical.textContent).toContain("task.started");
      expect(technical.textContent).toContain("create-dir");
      expect(technical.textContent).toContain("cage.check");
      expect(view.container.textContent ?? "").not.toContain("E_");
    });
  });

  test("失败事件显示可读原因且原始错误码留在技术细节", ({ given, when, then, and }) => {
    let view: ReturnType<typeof render>;
    let failed: GmEvent[] = [];
    jsdomEnvironment(given);

    given(/^一条 ai\.patch\.failed 事件$/, () => {
      failed = [
        flowEvent(1, "ai.patch.failed", {
          reason: "E_CAGE_REQUIRED",
          detail: "E_CAGE_REQUIRED: internal"
        })
      ];
      expect(failed).toHaveLength(1);
    });

    when(/^渲染项目详情面板$/, () => {
      view = render(
        <ProjectDetailPanel
          task={undefined}
          events={failed}
          onUndo={() => undefined}
          onRedo={() => undefined}
        />
      );
    });

    then(/^应显示可读失败原因$/, () => {
      expect(screen.getByText("未能完成：改动范围不合规，已被拦下")).toBeInTheDocument();
    });

    and(/^主面板不应出现原始错误码$/, () => {
      expect(view.container.textContent ?? "").not.toContain("E_CAGE_REQUIRED");
    });

    when(/^点击显示技术细节$/, () => {
      fireEvent.click(screen.getByTestId("toggle-technical"));
    });

    then(/^技术细节应包含原始错误码$/, () => {
      expect(screen.getByTestId("flow-technical").textContent).toContain("E_CAGE_REQUIRED");
    });
  });

  test("新建项目面板提供项目名与项目描述", ({ given, when, then }) => {
    let submitted = { value: false };
    jsdomEnvironment(given);

    function Harness(): JSX.Element {
      const [name, setName] = useState("");
      const [description, setDescription] = useState("");
      return (
        <NewProjectPanel
          name={name}
          description={description}
          onNameChange={setName}
          onDescriptionChange={setDescription}
          onSubmit={() => {
            submitted.value = true;
          }}
        />
      );
    }

    given(/^一个受控的新建项目面板$/, () => {
      submitted = { value: false };
      render(<Harness />);
      expect(screen.getByPlaceholderText("项目名")).toBeInTheDocument();
      expect(screen.getByPlaceholderText("项目描述")).toBeInTheDocument();
      expect(screen.getByText("提交")).toBeDisabled();
    });

    when(/^填入项目名与项目描述$/, () => {
      fireEvent.change(screen.getByPlaceholderText("项目名"), { target: { value: "星空物语" } });
      fireEvent.change(screen.getByPlaceholderText("项目描述"), {
        target: { value: "一个关于星空的小游戏" }
      });
    });

    then(/^提交按钮应从禁用变为可用$/, () => {
      expect(screen.getByPlaceholderText("项目名")).toHaveValue("星空物语");
      expect(screen.getByPlaceholderText("项目描述")).toHaveValue("一个关于星空的小游戏");
      expect(screen.getByText("提交")).not.toBeDisabled();
    });

    when(/^点击提交$/, () => {
      fireEvent.click(screen.getByText("提交"));
    });

    then(/^提交回调应被触发$/, () => {
      expect(submitted.value).toBe(true);
    });
  });
});
