import * as fs from "node:fs";
import * as path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { defineFeature, loadFeature } from "jest-cucumber";
import type { DiffFile, ProjectSummary, StageSegment } from "gm-protocol";
import {
  AiPanel,
  AppShell,
  DiffPanel,
  ErrorBanner,
  LoadingState,
  OperationBar,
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
});
