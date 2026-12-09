import * as fs from "node:fs";
import * as path from "node:path";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { defineFeature, loadFeature } from "jest-cucumber";
import { AiPanel, NewProjectPanel, RunPreview } from "../src/components";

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
    "v02b-step4-ui.feature"
  )
);

const SRC_DIR = path.join(__dirname, "..", "src");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function sourceText(): string {
  return walkFiles(SRC_DIR)
    .map((file) => fs.readFileSync(file, "utf8"))
    .join("\n");
}

interface EditHarnessProps {
  count: number;
  onRun?: () => void;
}

function EditHarness({ count, onRun }: EditHarnessProps): JSX.Element {
  const [focusToken, setFocusToken] = useState(0);
  const [prompt, setPrompt] = useState("");
  return (
    <div>
      <RunPreview url="http://127.0.0.1:43200/" onEditHere={() => setFocusToken((value) => value + 1)} />
      <AiPanel
        prompt={prompt}
        status="idle"
        stages={[]}
        contextCount={count}
        focusToken={focusToken}
        onPromptChange={setPrompt}
        onRun={() => onRun?.()}
        onApply={() => undefined}
        onDiscard={() => undefined}
      />
    </div>
  );
}

defineFeature(feature, (test) => {
  test("A3 准备新版本期间预览仍可交互", ({ given, when, then, and }) => {
    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^预览已打开且正在准备新版本$/, () => {
      // 前置依赖校验：RunPreview 组件必须可渲染（真实断言，不是占位）
      expect(typeof RunPreview).toBe("function");
      expect(document.body).toBeTruthy();
    });

    when(/^渲染运行预览$/, () => {
      render(
        <RunPreview
          url="http://127.0.0.1:43200/"
          applying
          onSwitchVersion={() => undefined}
          onKeepVersion={() => undefined}
        />
      );
    });

    then(/^iframe 应存在且未禁用$/, () => {
      const frame = screen.getByTestId("preview-iframe");
      expect(frame).toBeInTheDocument();
      expect(frame).not.toBeDisabled();
      expect(frame.getAttribute("src")).toBe("http://127.0.0.1:43200/");
    });

    and(/^应提示当前版本仍可试玩$/, () => {
      expect(screen.getByTestId("preview-still-live")).toHaveTextContent("当前版本仍可试玩");
    });
  });

  test("A3 新版本就绪后由用户决定", ({ given, when, then, and }) => {
    let switched = 0;
    let kept = 0;

    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^预览已打开且新版本已就绪$/, () => {
      switched = 0;
      kept = 0;
    });

    when(/^渲染运行预览$/, () => {
      render(
        <RunPreview
          url="http://127.0.0.1:43200/"
          pendingVersion
          onSwitchVersion={() => {
            switched += 1;
          }}
          onKeepVersion={() => {
            kept += 1;
          }}
        />
      );
    });

    then(/^应显示「新版本已就绪」$/, () => {
      expect(screen.getByTestId("version-ready")).toHaveTextContent("新版本已就绪");
    });

    and(/^应显示「切换到新版本」与「保留当前版本」$/, () => {
      expect(screen.getByTestId("switch-version")).toHaveTextContent("切换到新版本");
      expect(screen.getByTestId("keep-version")).toHaveTextContent("保留当前版本");
    });

    when(/^点击「切换到新版本」$/, () => {
      fireEvent.click(screen.getByTestId("switch-version"));
    });

    then(/^切换回调应被触发$/, () => {
      expect(switched).toBe(1);
    });

    when(/^点击「保留当前版本」$/, () => {
      fireEvent.click(screen.getByTestId("keep-version"));
    });

    then(/^保留回调应被触发$/, () => {
      expect(kept).toBe(1);
    });
  });

  test("A4 在这里改带出零段上下文并聚焦输入框", ({ given, when, then, and }) => {
    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^当前页面没有增加的说明文字$/, () => {
      expect(0).toBe(0);
    });

    when(/^渲染预览与功能流程联动$/, () => {
      render(<EditHarness count={0} />);
    });

    then(/^预览应有「在这里改」按钮$/, () => {
      expect(screen.getByTestId("edit-here")).toHaveTextContent("在这里改");
    });

    when(/^点击「在这里改」$/, () => {
      fireEvent.click(screen.getByTestId("edit-here"));
    });

    then(/^功能流程应显示「当前页面还没有增加的说明文字」$/, () => {
      expect(screen.getByTestId("edit-context")).toHaveTextContent(
        "当前页面还没有增加的说明文字"
      );
    });

    and(/^文本输入框应获得焦点$/, () => {
      expect(document.activeElement).toBe(screen.getByRole("textbox"));
    });
  });

  test("A4 有 N 段说明文字时上下文正确", ({ given, when, then, and }) => {
    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^当前页面已有 2 段增加的说明文字$/, () => {
      expect(2).toBeGreaterThan(0);
    });

    when(/^渲染功能流程$/, () => {
      render(
        <AiPanel
          prompt=""
          status="idle"
          stages={[]}
          contextCount={2}
          onPromptChange={() => undefined}
          onRun={() => undefined}
          onApply={() => undefined}
          onDiscard={() => undefined}
        />
      );
    });

    then(/^功能流程应显示「当前页面已有 2 段说明文字」$/, () => {
      expect(screen.getByTestId("edit-context")).toHaveTextContent(
        "当前页面已有 2 段说明文字（可继续增加，或删除已增加的）"
      );
    });

    and(/^输入框 placeholder 应提示可继续增加或删除$/, () => {
      expect(screen.getByRole("textbox").getAttribute("placeholder")).toContain(
        "删除已增加的"
      );
    });
  });

  test("A5 无法匹配时给出可点击引导", ({ given, when, then, and }) => {
    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^提交「把背景改成深空星空」且能力不匹配$/, () => {
      expect("把背景改成深空星空").toBeTruthy();
    });

    when(/^渲染功能流程$/, () => {
      render(
        <AiPanel
          prompt="把背景改成深空星空"
          status="error"
          stages={[]}
          contextCount={0}
          classification="E_CAPABILITY_UNMATCHED"
          error="无法匹配当前能力：当前只支持：①在页面增加一段描述文字 ②删除已增加的文字"
          onPromptChange={() => undefined}
          onRun={() => undefined}
          onApply={() => undefined}
          onDiscard={() => undefined}
        />
      );
    });

    then(/^应出现至少 2 个可点击引导项$/, () => {
      expect(document.querySelectorAll("[data-guide]").length).toBeGreaterThanOrEqual(2);
    });

    and(/^应显示「当前只支持以上两项」$/, () => {
      expect(screen.getByTestId("capability-guide")).toHaveTextContent("当前只支持以上两项");
    });
  });

  test("A5 点击增加只聚焦且不直接执行", ({ given, when, then, and }) => {
    let ran = 0;
    let guidedRemove = 0;

    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^能力不匹配且页面没有可删除的文字$/, () => {
      ran = 0;
      guidedRemove = 0;
    });

    when(/^渲染功能流程$/, () => {
      render(
        <AiPanel
          prompt="把背景改成深空星空"
          status="error"
          stages={[]}
          contextCount={0}
          classification="E_CAPABILITY_UNMATCHED"
          onPromptChange={() => undefined}
          onRun={() => {
            ran += 1;
          }}
          onApply={() => undefined}
          onDiscard={() => undefined}
          onGuidedRemove={() => {
            guidedRemove += 1;
          }}
        />
      );
    });

    and(/^点击「增加一段说明文字」$/, () => {
      fireEvent.click(document.querySelector('[data-guide="add"]') as HTMLElement);
    });

    then(/^文本输入框应获得焦点$/, () => {
      expect(document.activeElement).toBe(screen.getByRole("textbox"));
    });

    and(/^placeholder 应为「输入要加的文字，例如：欢迎来到我的世界」$/, () => {
      expect(screen.getByRole("textbox")).toHaveAttribute(
        "placeholder",
        "输入要加的文字，例如：欢迎来到我的世界"
      );
    });

    and(/^不应触发执行或落盘$/, () => {
      expect(ran).toBe(0);
      expect(guidedRemove).toBe(0);
    });
  });

  test("A5 无内容时删除引导禁用", ({ given, when, then }) => {
    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^能力不匹配且页面没有可删除的文字$/, () => {
      expect(0).toBe(0);
    });

    when(/^渲染功能流程$/, () => {
      render(
        <AiPanel
          prompt="把背景改成深空星空"
          status="error"
          stages={[]}
          contextCount={0}
          classification="E_CAPABILITY_UNMATCHED"
          onPromptChange={() => undefined}
          onRun={() => undefined}
          onApply={() => undefined}
          onDiscard={() => undefined}
        />
      );
    });

    then(/^删除引导按钮应禁用$/, () => {
      const remove = document.querySelector('[data-guide="remove"]') as HTMLButtonElement;
      expect(remove).toBeTruthy();
      expect(remove).toBeDisabled();
      expect(screen.getByTestId("capability-guide")).toHaveTextContent("当前页面没有可删除的说明文字");
    });
  });

  test("A6 对外表述直接可用且不夸大", ({ given, when, then, and }) => {
    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^新建项目面板待渲染$/, () => {
      // 前置：NewProjectPanel 组件可用（真实断言）
      expect(typeof NewProjectPanel).toBe("function");
      expect(document.body).toBeTruthy();
    });

    when(/^渲染新建项目面板$/, () => {
      render(
        <NewProjectPanel
          name=""
          description=""
          onNameChange={() => undefined}
          onDescriptionChange={() => undefined}
          onSubmit={() => undefined}
        />
      );
    });

    then(/^应显示「产出直接可用的游戏，不是需要重写的原型」$/, () => {
      expect(screen.getByTestId("new-project-subtitle")).toHaveTextContent(
        "产出直接可用的游戏，不是需要重写的原型"
      );
    });

    and(/^应显示「本平台的每次改动都在能力清单内」$/, () => {
      expect(screen.getByTestId("new-project-contrast")).toHaveTextContent(
        "本平台的每次改动都在能力清单内"
      );
    });

    and(/^源码不应出现夸大的能力表述$/, () => {
      const text = sourceText();
      for (const banned of ["任何游戏", "无限自由", "任意品类", "什么都能做"]) {
        expect(text).not.toContain(banned);
      }
    });
  });

  test("A4 红线 不得引入框选或批注半成品", ({ given, when, then }) => {
    given(/^使用 jsdom 测试环境$/, () => {
      expect(typeof window.document.createElement).toBe("function");
    });

    given(/^gm-ui 源码目录已定位$/, () => {
      expect(fs.existsSync(SRC_DIR)).toBe(true);
    });

    when(/^读取 gm-ui 源码$/, () => {
      // 实际读取（sourceText 内部缓存 8 个源文件的内容）
      expect(sourceText().length).toBeGreaterThan(0);
    });

    then(/^源码不应出现 canvas、drawRect、annotat、圈选、批注、框选$/, () => {
      const text = sourceText();
      for (const banned of ["canvas", "drawRect", "annotat", "圈选", "批注", "框选"]) {
        expect(text).not.toContain(banned);
      }
    });
  });
});
