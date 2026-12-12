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

/**
 * 种类 → 它必须声明的协议包（与平台侧一致：platform.edit → gm-protocol-edit）。
 * 写错（如 game.page 引 gm-protocol）就是「协议不对应种类」，加载时就该报错，
 * 而不是等到运行时才发现钩子对不上。
 */
export const GAME_MODULE_KIND_PROTOCOL: Readonly<Record<GameModuleKind, string>> = {
  "game.page": "gm-game-protocol-page",
  "game.logic": "gm-game-protocol-logic"
};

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
      if (definition === null || typeof definition !== "object" || Array.isArray(definition)) {
        throw new GameModuleManifestError(manifestPath, "清单必须是 JSON 对象");
      }
      if (typeof definition.id !== "string" || definition.id.length === 0) {
        throw new GameModuleManifestError(manifestPath, "缺少字符串字段 id");
      }
      const kind = assertGameModuleKind(definition.kind, definition.id);
      if (typeof definition.protocol !== "string" || definition.protocol.length === 0) {
        throw new GameModuleManifestError(
          manifestPath,
          `缺少字符串字段 protocol（${kind} 必须声明 ${GAME_MODULE_KIND_PROTOCOL[kind]}）`
        );
      }
      if (definition.protocol !== GAME_MODULE_KIND_PROTOCOL[kind]) {
        throw new GameModuleManifestError(
          manifestPath,
          `protocol "${definition.protocol}" 与种类 ${kind} 不匹配（应为 ${GAME_MODULE_KIND_PROTOCOL[kind]}）`
        );
      }
      // 内容文件 src/module.json（与平台模组同构：根 module.json 是清单，
      // src/module.json 是内容）。内容可选（纯清单模组也合法），但一旦存在就必须合法。
      const contentPath = path.join(dir, "src", "module.json");
      if (fs.existsSync(contentPath)) {
        let content: unknown;
        try {
          content = JSON.parse(fs.readFileSync(contentPath, "utf8"));
        } catch (error) {
          throw new GameModuleManifestError(contentPath, `JSON 解析失败: ${(error as Error).message}`);
        }
        if (content === null || typeof content !== "object" || Array.isArray(content)) {
          throw new GameModuleManifestError(contentPath, "内容必须是 JSON 对象");
        }
        const overlay = content as Record<string, unknown>;
        // 内容不允许改写身份字段（id/kind/protocol 只属于根清单）
        for (const reserved of ["id", "kind", "protocol"] as const) {
          if (reserved in overlay) {
            throw new GameModuleManifestError(
              contentPath,
              `内容文件不允许声明 "${reserved}"（只属于根 module.json）`
            );
          }
        }
        definition = { ...definition, ...overlay } as GameModuleDefinition;
      }
      registry.register({
        id: definition.id,
        kind,
        dir,
        definition
      });
    }
  }
  return registry;
}
