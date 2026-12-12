import * as fs from "node:fs";
import * as path from "node:path";
import type { GameModuleDefinition, GameModuleKind } from "gm-game-protocol";

export interface GameModuleRecord {
  id: string;
  kind: GameModuleKind;
  dir: string;
  definition: GameModuleDefinition;
}

export const GAME_MODULE_KINDS: readonly GameModuleKind[] = ["game.page", "game.logic"];

export const GAME_MODULE_KIND_UNKNOWN = "E_GAME_MODULE_KIND_UNKNOWN";

export class GameModuleKindError extends Error {
  readonly code = GAME_MODULE_KIND_UNKNOWN;

  constructor(kind: unknown) {
    super(`${GAME_MODULE_KIND_UNKNOWN}: ${String(kind)}`);
    this.name = "GameModuleKindError";
  }
}

export function isGameModuleKind(value: unknown): value is GameModuleKind {
  return typeof value === "string" && (GAME_MODULE_KINDS as readonly string[]).includes(value);
}

export function assertGameModuleKind(value: unknown): GameModuleKind {
  if (!isGameModuleKind(value)) {
    throw new GameModuleKindError(value);
  }
  return value;
}

/**
 * A game module registry keyed by kind. It reads each package's `module.json`
 * only: game modules are described by data, exactly like platform modules.
 */
export class GameModuleRegistry {
  private readonly byKindMap = new Map<GameModuleKind, GameModuleRecord[]>();

  register(record: GameModuleRecord): void {
    const kind = assertGameModuleKind(record.kind);
    const list = this.byKindMap.get(kind) ?? [];
    list.push({ ...record, kind });
    this.byKindMap.set(kind, list);
  }

  get(id: string): GameModuleRecord | undefined {
    for (const list of this.byKindMap.values()) {
      const found = list.find((record) => record.id === id);
      if (found) {
        return found;
      }
    }
    return undefined;
  }

  byKind(kind: GameModuleKind): GameModuleRecord[] {
    return [...(this.byKindMap.get(kind) ?? [])];
  }

  all(): GameModuleRecord[] {
    return [...this.byKindMap.values()].flat();
  }
}

export function loadGameModules(roots: string[]): GameModuleRegistry {
  const registry = new GameModuleRegistry();
  for (const root of roots) {
    if (!fs.existsSync(root)) {
      continue;
    }
    for (const name of fs.readdirSync(root).sort()) {
      const dir = path.join(root, name);
      const manifestPath = path.join(dir, "module.json");
      if (!fs.existsSync(manifestPath)) {
        continue;
      }
      let definition: GameModuleDefinition;
      try {
        definition = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as GameModuleDefinition;
      } catch {
        continue;
      }
      if (typeof definition.id !== "string") {
        continue;
      }
      registry.register({
        id: definition.id,
        kind: assertGameModuleKind(definition.kind),
        dir,
        definition
      });
    }
  }
  return registry;
}
