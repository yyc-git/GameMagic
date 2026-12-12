import type { ModContext } from "gm-protocol";

/**
 * `game-ui-home` conforms to the game-module protocol: it declares a kind, an
 * id and an `init` hook. Rendering behaviour is intentionally unchanged this
 * round (the game kernel only drives the lifecycle).
 */
export const kind = "game.ui" as const;
export const id = "game-ui-home";

export interface HomeRender {
  page: "home";
  title: string;
  panels: { id: string; label: string }[];
}

export interface GameModuleContext {
  moduleId: string;
  dt: number;
}

export function init(_ctx: GameModuleContext): void {
  // Lifecycle hook: the kernel records that init ran. No rendering yet.
}

export function update(_dt: number, _ctx: GameModuleContext): void {
  // No per-frame work yet.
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
