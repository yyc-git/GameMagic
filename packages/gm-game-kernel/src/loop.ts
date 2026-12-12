import type { GameModule, GameModuleContext, GameModuleKind } from "./protocol";

export interface LoopLog {
  type: "init" | "update" | "render";
  moduleId?: string;
  kind?: GameModuleKind;
}

export interface RenderOutput {
  moduleId: string;
  kind: GameModuleKind;
  output: unknown;
}

/**
 * The game loop.
 *
 * Scheduling is explicit:
 *   init()  -> page modules first (mount + initial render), then logic init
 *   update() -> logic modules only
 *   render() -> page modules only
 *   frame()  -> update(dt), then render()
 */
export class Loop {
  private readonly logsList: LoopLog[] = [];
  private readonly mountedList: RenderOutput[] = [];
  private renderList: RenderOutput[] = [];

  constructor(private readonly modules: GameModule[] = []) {}

  private modulesOfKind(kind: GameModuleKind): GameModule[] {
    return this.modules.filter((module) => module.kind === kind);
  }

  private context(moduleId: string, dt: number): GameModuleContext {
    return { moduleId, dt };
  }

  private renderModule(module: GameModule): RenderOutput {
    this.logsList.push({ type: "render", moduleId: module.id, kind: module.kind });
    return {
      moduleId: module.id,
      kind: module.kind,
      output: module.render?.(this.context(module.id, 0))
    };
  }

  init(): void {
    for (const module of this.modulesOfKind("game.page")) {
      this.logsList.push({ type: "init", moduleId: module.id, kind: module.kind });
      module.init?.(this.context(module.id, 0));
      this.mountedList.push(this.renderModule(module));
    }
    for (const module of this.modulesOfKind("game.logic")) {
      this.logsList.push({ type: "init", moduleId: module.id, kind: module.kind });
      module.init?.(this.context(module.id, 0));
    }
  }

  update(dt = 0): void {
    for (const module of this.modulesOfKind("game.logic")) {
      this.logsList.push({ type: "update", moduleId: module.id, kind: module.kind });
      module.update?.(dt, this.context(module.id, dt));
    }
  }

  render(): void {
    this.renderList = this.modulesOfKind("game.page").map((module) => this.renderModule(module));
  }

  frame(dt = 0): void {
    this.update(dt);
    this.render();
  }

  logs(): LoopLog[] {
    return this.logsList;
  }

  mounted(): RenderOutput[] {
    return [...this.mountedList];
  }

  renders(): RenderOutput[] {
    return [...this.renderList];
  }
}
