import type { GameModule, GameModuleContext } from "./protocol";

export interface LoopLog {
  type: "init" | "update" | "render";
  moduleId?: string;
}

/**
 * The game loop. Minimal skeleton: `init()` once, then `update(dt)` and
 * `render()` every frame via `frame(dt)`. Each hook is recorded in `logs()` so
 * a driver/test can observe what actually ran.
 */
export class Loop {
  private readonly logsList: LoopLog[] = [];

  constructor(private readonly modules: GameModule[] = []) {}

  private context(moduleId: string, dt: number): GameModuleContext {
    return { moduleId, dt };
  }

  init(): void {
    for (const module of this.modules) {
      this.logsList.push({ type: "init", moduleId: module.id });
      module.init?.(this.context(module.id, 0));
    }
  }

  update(dt = 0): void {
    for (const module of this.modules) {
      this.logsList.push({ type: "update", moduleId: module.id });
      module.update?.(dt, this.context(module.id, dt));
    }
  }

  render(): void {
    for (const module of this.modules) {
      this.logsList.push({ type: "render", moduleId: module.id });
      module.render?.(this.context(module.id, 0));
    }
  }

  frame(dt = 0): void {
    this.update(dt);
    this.render();
  }

  logs(): LoopLog[] {
    return this.logsList;
  }
}
