import { Loop, type LoopLog } from "./loop";
import { inertModule, loadGameModules, type GameModuleRecord } from "./registry";
import type { GameModule, GameModuleKind } from "./protocol";

export type { GameModule, GameModuleKind, GameModuleContext } from "./protocol";
export type { LoopLog } from "./loop";
export { Loop } from "./loop";
export { GameModuleRegistry, loadGameModules } from "./registry";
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
  modules(): { id: string; kind: GameModuleKind }[];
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
    return recordsFor(ids).map(inertModule);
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
    modules() {
      return recordsFor().map((record) => ({ id: record.id, kind: record.kind }));
    }
  };
}
