import { Loop, type LoopLog, type RenderOutput } from "./loop";
import { assertGameModuleKind, loadGameModules, type GameModuleRecord } from "./registry";
import { renderPageDefinition } from "./renderer-page";
import type { GameModule, GameModuleKind } from "./protocol";

export type { GameModule, GameModuleContext, GameModuleKind, GameModuleDefinition } from "./protocol";
export type { LoopLog, RenderOutput } from "./loop";
export type { RenderedPage } from "./renderer-page";
export { Loop } from "./loop";
export { renderPageDefinition, GAME_PAGE_INVALID } from "./renderer-page";
export {
  GameModuleKindError,
  GameModuleManifestError,
  GAME_MODULE_KIND_UNKNOWN,
  GAME_MODULE_MANIFEST_INVALID,
  GameModuleRegistry,
  GAME_MODULE_KINDS,
  GAME_MODULE_KIND_PROTOCOL,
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

  function recordsByKind(ids?: string[]): {
    pages: GameModuleRecord[];
    logics: GameModuleRecord[];
  } {
    const wanted = ids && ids.length > 0 ? new Set(ids) : undefined;
    const keep = (record: GameModuleRecord): boolean => !wanted || wanted.has(record.id);
    return {
      pages: registry.byKind("game.page").filter(keep),
      logics: registry.byKind("game.logic").filter(keep)
    };
  }

  function recordsFor(ids?: string[]): GameModuleRecord[] {
    const { pages, logics } = recordsByKind(ids);
    return [...pages, ...logics];
  }

  function resolveModules(ids?: string[]): GameModule[] {
    if (options.modules && options.modules.length > 0) {
      const wanted = ids && ids.length > 0 ? new Set(ids) : undefined;
      const selected = wanted
        ? options.modules.filter((module) => wanted.has(module.id))
        : options.modules;
      for (const module of selected) {
        assertGameModuleKind(module.kind, module.id);
      }
      return [
        ...selected.filter((module) => module.kind === "game.page"),
        ...selected.filter((module) => module.kind === "game.logic")
      ];
    }
    const { pages, logics } = recordsByKind(ids);
    return [...pages.map(moduleFromRecord), ...logics.map(moduleFromRecord)];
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
