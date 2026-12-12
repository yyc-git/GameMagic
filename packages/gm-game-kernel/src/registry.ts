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

/**
 * 清单文件本身不合法（JSON 语法错 / 缺 id）。
 * 与平台侧一致：坏 JSON 不许静默跳过——用户写错 module.json 时零提示，
 * 表现为「模组神秘不生效」，比直接报错难查得多。
 */
export const GAME_MODULE_MANIFEST_INVALID = "E_GAME_MODULE_MANIFEST_INVALID";

export class GameModuleManifestError extends Error {
  readonly code = GAME_MODULE_MANIFEST_INVALID;

  constructor(manifestPath: string, reason: string) {
    super(`${GAME_MODULE_MANIFEST_INVALID}: ${manifestPath} — ${reason}`);
    this.name = "GameModuleManifestError";
  }
}

export class GameModuleKindError extends Error {
  readonly code = GAME_MODULE_KIND_UNKNOWN;

  constructor(kind: unknown, id?: string) {
    const where = id ? `module "${id}"` : "module";
    super(`${GAME_MODULE_KIND_UNKNOWN}: ${where} declares unsupported kind "${String(kind)}"`);
    this.name = "GameModuleKindError";
  }
}

export function isGameModuleKind(value: unknown): value is GameModuleKind {
  return typeof value === "string" && (GAME_MODULE_KINDS as readonly string[]).includes(value);
}

export function assertGameModuleKind(value: unknown, id?: string): GameModuleKind {
  if (!isGameModuleKind(value)) {
    throw new GameModuleKindError(value, id);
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
    const kind = assertGameModuleKind(record.kind, record.id);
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
      } catch (error) {
        throw new GameModuleManifestError(manifestPath, `JSON 解析失败: ${(error as Error).message}`);
      }
      if (typeof definition.id !== "string" || definition.id.length === 0) {
        throw new GameModuleManifestError(manifestPath, "缺少字符串字段 id");
      }
      registry.register({
        id: definition.id,
        kind: assertGameModuleKind(definition.kind, definition.id),
        dir,
        definition
      });
    }
  }
  return registry;
}
