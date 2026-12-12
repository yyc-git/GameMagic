import { Loop, type LoopLog, type RenderOutput } from "./loop";
import { loadGameModules, type GameModuleRecord } from "./registry";
import { renderPageDefinition } from "./renderer-page";
import type { GameModule, GameModuleKind } from "./protocol";

export type { GameModule, GameModuleContext, GameModuleKind, GameModuleDefinition } from "./protocol";
export type { LoopLog, RenderOutput } from "./loop";
export type { RenderedPage } from "./renderer-page";
export { Loop } from "./loop";
export { renderPageDefinition, GAME_PAGE_INVALID } from "./renderer-page";
export {
  GameModuleKindError,
  GAME_MODULE_KIND_UNKNOWN,
  GameModuleRegistry,
  GAME_MODULE_KINDS,
  assertGameModuleKind,
  isGameModuleKind,
  loadGameModules
} from "./registry";
export type { GameModuleRecord } from "./registry";

export interface GameKernelOptions {
  /** Roots scanned for each game module's `module.json`, defaulting to `game-modules`. */
  moduleRoots?: string[];
  /**
   * Modules supplied directly (e.g. already-instantiated game modules). When
   * present these are driven instead of the on-disk registry.
   */
  modules?: GameModule[];
}

export interface GameKernel {
  init(ids?: string[]): void;
  update(dt?: number): void;
  render(): void;
  frame(dt?: number): void;
  logs(): LoopLog[];
  mounted(): RenderOutput[];
  renders(): RenderOutput[];
  modules(): { id: string; kind: GameModuleKind }[];
}

function moduleFromRecord(record: GameModuleRecord): GameModule {
  if (record.kind === "game.page") {
    return {
      kind: "game.page",
      id: record.id,
      render: () => renderPageDefinition(record.definition)
    };
  }
  return { kind: "game.logic", id: record.id };
}

/**
 * Build the game kernel facade. It loads game modules by kind from their
 * module definition files and drives them through a {@link Loop}. Modules are
 * data; behaviour hooks are optional, so a data-only module still participates
 * in the lifecycle.
 */
export function createGameKernel(options: GameKernelOptions = {}): GameKernel {
  const roots = options.moduleRoots ?? ["game-modules"];
  const registry = loadGameModules(roots);
  let loop: Loop | undefined;

  function recordsFor(ids?: string[]): GameModuleRecord[] {
    if (!ids || ids.length === 0) {
      return registry.all();
    }
    const out: GameModuleRecord[] = [];
    for (const id of ids) {
      const record = registry.get(id);
      if (record) {
        out.push(record);
      }
    }
    return out;
  }

  function resolveModules(ids?: string[]): GameModule[] {
    if (options.modules && options.modules.length > 0) {
      if (!ids || ids.length === 0) {
        return options.modules;
      }
      const wanted = new Set(ids);
      return options.modules.filter((module) => wanted.has(module.id));
    }
    return recordsFor(ids).map(moduleFromRecord);
  }

  return {
    init(ids) {
      loop = new Loop(resolveModules(ids));
      loop.init();
    },
    update(dt = 0) {
      loop?.update(dt);
    },
    render() {
      loop?.render();
    },
    frame(dt = 0) {
      loop?.frame(dt);
    },
    logs() {
      return loop?.logs() ?? [];
    },
    mounted() {
      return loop?.mounted() ?? [];
    },
    renders() {
      return loop?.renders() ?? [];
    },
    modules() {
      return recordsFor().map((record) => ({ id: record.id, kind: record.kind }));
    }
  };
}
