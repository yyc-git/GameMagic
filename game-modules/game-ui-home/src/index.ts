import type { ModContext } from "gm-protocol";

export interface HomeRender {
  page: "home";
  title: string;
  panels: { id: string; label: string }[];
}

export function render(): HomeRender {
  return {
    page: "home",
    title: "首页",
    panels: [
      { id: "project-list", label: "项目列表" },
      { id: "run-preview", label: "运行预览" },
      { id: "ai-panel", label: "AI 改进" }
    ]
  };
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "game-ui-home activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
