import * as fs from "node:fs";
import * as path from "node:path";
import type { GameModule, GameModuleKind } from "./protocol";

export interface GameModuleRecord {
  id: string;
  kind: GameModuleKind;
  dir: string;
  definition: Record<string, unknown>;
}

const KNOWN_KINDS: readonly GameModuleKind[] = ["game.ui", "game.logic"];

function isGameKind(value: unknown): value is GameModuleKind {
  return typeof value === "string" && (KNOWN_KINDS as readonly string[]).includes(value);
}

/**
 * A game module registry keyed by kind. It reads each package's `module.json`
 * only — game modules are described by data, exactly like platform modules.
 */
export class GameModuleRegistry {
  private readonly byKind = new Map<GameModuleKind, GameModuleRecord[]>();

  register(record: GameModuleRecord): void {
    const list = this.byKind.get(record.kind) ?? [];
    list.push(record);
    this.byKind.set(record.kind, list);
  }

  get(id: string): GameModuleRecord | undefined {
    for (const list of this.byKind.values()) {
      const found = list.find((record) => record.id === id);
      if (found) {
        return found;
      }
    }
    return undefined;
  }

  byKinds(kind: GameModuleKind): GameModuleRecord[] {
    return [...(this.byKind.get(kind) ?? [])];
  }

  all(): GameModuleRecord[] {
    return [...this.byKind.values()].flat();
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
      let definition: Record<string, unknown>;
      try {
        definition = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (!isGameKind(definition.kind) || typeof definition.id !== "string") {
        continue;
      }
      registry.register({
        id: definition.id,
        kind: definition.kind,
        dir,
        definition
      });
    }
  }
  return registry;
}

/** A module instance with no behaviour beyond the lifecycle no-ops. */
export function inertModule(record: GameModuleRecord): GameModule {
  return { kind: record.kind, id: record.id };
}
