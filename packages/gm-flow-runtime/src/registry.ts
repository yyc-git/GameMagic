import * as fs from "node:fs";
import * as path from "node:path";
import type {
  PlatformModuleDefinition,
  PlatformModuleStatus,
  PlatformModulesView
} from "gm-protocol";
import {
  GM_PROTOCOL_VERSION,
  isPlatformModuleKind,
  isPlatformOp,
  PLATFORM_MODULE_KINDS,
  satisfiesRange
} from "gm-protocol";
import type { AssetPackage } from "gm-protocol-project";
import { PlatformModuleRegistry } from "gm-kernel";
import { mergeModuleDefinition } from "./definition";

export interface PlatformModuleRecord {
  definition: PlatformModuleDefinition;
  status: PlatformModuleStatus;
  reasons: string[];
  dir: string;
  /** Absolute path to the package's behaviour definition (`src/module.json`). */
  definitionPath: string;
  /** Absolute path to the package manifest (`module.json`). */
  rootManifestPath: string;
}

export interface PlatformRegistryLoad {
  registry: PlatformModuleRegistry;
  assets: Map<string, AssetPackage>;
  definitions: Map<string, PlatformModuleRecord>;
}

export interface LoadPlatformOptions {
  repoRoot?: string;
  moduleRoot?: string;
  assetRoot?: string;
}

type JsonRead =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; error: string };

/**
 * Strict JSON read: a parse failure is reported, never silently turned into an
 * empty object. Callers decide the status; this function never hides a broken
 * file behind `{}`.
 */
function readJson(file: string): JsonRead {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown> };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function repoRoot(): string {
  return process.env.GM_REPO_ROOT ?? process.cwd();
}

function walkAssetFiles(dir: string, out: string[]): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".tmp") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkAssetFiles(full, out);
    } else if (entry.name === "asset.json") {
      out.push(full);
    }
  }
  return out;
}

/** Index every `asset-lib/<kind>/<dir>/asset.json`; keyed by `asset.json.id`. */
export function loadAssetIndex(root: string): Map<string, AssetPackage> {
  const assets = new Map<string, AssetPackage>();
  if (!fs.existsSync(root)) {
    return assets;
  }
  for (const file of walkAssetFiles(root, [])) {
    const meta = readJson(file);
    if (!meta.ok) {
      continue;
    }
    const value = meta.value;
    if (typeof value.id !== "string" || typeof value.kind !== "string") {
      continue;
    }
    const dir = path.dirname(file);
    assets.set(value.id, {
      id: value.id,
      kind: value.kind,
      version: typeof value.version === "string" ? value.version : "0.0.0",
      label: typeof value.label === "string" ? value.label : value.id,
      dir,
      entry: typeof value.entry === "string" ? value.entry : ".",
      meta: value
    });
  }
  return assets;
}

export function assetRootPath(repo = repoRoot()): string {
  return path.join(repo, "asset-lib");
}

/** Absolute base directory for an asset's `entry` (read-only). */
export function resolveAssetBase(assetId: string, root = assetRootPath()): string | undefined {
  const asset = loadAssetIndex(root).get(assetId);
  if (!asset) {
    return undefined;
  }
  return path.resolve(asset.dir, asset.entry);
}

function validate(
  definition: PlatformModuleDefinition,
  sourceExists: boolean,
  assets: Map<string, AssetPackage>
): { status: PlatformModuleStatus; reasons: string[] } {
  if (!isPlatformModuleKind(definition.kind)) {
    return { status: "invalid-kind", reasons: [`未知 kind: ${definition.kind}`] };
  }
  if (!sourceExists) {
    return { status: "unavailable", reasons: [`模组定义缺失: src/module.json`] };
  }
  if (!Array.isArray(definition.steps) || definition.steps.length === 0) {
    return { status: "invalid-steps", reasons: [`src/module.json 缺少 steps 或 steps 为空`] };
  }
  const badOp = definition.steps.find((step) => !isPlatformOp(step.op));
  if (badOp) {
    return { status: "invalid-op", reasons: [`未知步骤 op: ${badOp.op}`] };
  }
  const missingAsset = Object.values(definition.assets ?? {}).find(
    (assetId) => !assets.has(assetId)
  );
  if (missingAsset) {
    return { status: "asset-missing", reasons: [`资产不存在: ${missingAsset}`] };
  }
  if (!satisfiesRange(GM_PROTOCOL_VERSION, definition.protocolRange)) {
    return {
      status: "incompatible",
      reasons: [`协议不兼容: ${GM_PROTOCOL_VERSION} 不满足 ${definition.protocolRange}`]
    };
  }
  return { status: "available", reasons: [] };
}

/**
 * Scan `platform-modules/*\/module.json`, merge the package's
 * `src/module.json`, validate, and register by kind. A malformed behaviour
 * definition becomes `invalid-json`; a parsed file with no steps becomes
 * `invalid-steps`. Neither is ever promoted to `available`.
 */
export function loadPlatformRegistry(options: LoadPlatformOptions = {}): PlatformRegistryLoad {
  const repo = options.repoRoot ?? repoRoot();
  const moduleRoot = options.moduleRoot ?? path.join(repo, "platform-modules");
  const assets = loadAssetIndex(options.assetRoot ?? assetRootPath(repo));
  const registry = new PlatformModuleRegistry();
  const definitions = new Map<string, PlatformModuleRecord>();

  if (!fs.existsSync(moduleRoot)) {
    return { registry, assets, definitions };
  }

  const dirs = fs
    .readdirSync(moduleRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((left, right) => left.name.localeCompare(right.name));

  for (const entry of dirs) {
    const dir = path.join(moduleRoot, entry.name);
    const rootManifestPath = path.join(dir, "module.json");
    const rootManifest = readJson(rootManifestPath);
    if (!rootManifest.ok) {
      continue;
    }
    const sourceFile = path.join(dir, "src", "module.json");
    const sourceExists = fs.existsSync(sourceFile);

    let source: Record<string, unknown> = {};
    let override: { status: PlatformModuleStatus; reasons: string[] } | undefined;
    if (sourceExists) {
      const parsed = readJson(sourceFile);
      if (parsed.ok) {
        source = parsed.value;
      } else {
        const reason = "error" in parsed ? parsed.error : "未知解析错误";
        override = {
          status: "invalid-json",
          reasons: [`src/module.json 解析失败: ${reason}`]
        };
      }
    }

    const definition = mergeModuleDefinition(rootManifest.value, source, entry.name);
    const { status, reasons } = override ?? validate(definition, sourceExists, assets);
    const record: PlatformModuleRecord = {
      definition,
      status,
      reasons,
      dir,
      definitionPath: sourceFile,
      rootManifestPath
    };
    definitions.set(definition.id, record);
    registry.register(definition, status, reasons, {
      definitionPath: sourceFile,
      rootManifestPath
    });
  }

  return { registry, assets, definitions };
}

/** RPC view: only kind + id + label + status, never paths or internals. */
export function platformModulesView(load: PlatformRegistryLoad): PlatformModulesView {
  const kinds: PlatformModulesView["kinds"] = {};
  for (const kind of PLATFORM_MODULE_KINDS) {
    kinds[kind] = load.registry.list(kind).map((item) => ({
      id: item.definition.id,
      label: item.definition.label,
      status: item.status
    }));
  }
  return { kinds, missing: load.registry.standardMissingKinds() };
}
