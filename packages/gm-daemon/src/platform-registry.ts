import * as fs from "node:fs";
import * as path from "node:path";
import type {
  AssetPackage,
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
import { PlatformModuleRegistry } from "gm-kernel";
import { repoRoot } from "./config";

export interface PlatformModuleRecord {
  definition: PlatformModuleDefinition;
  status: PlatformModuleStatus;
  reasons: string[];
  dir: string;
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

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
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
    if (!meta || typeof meta.id !== "string" || typeof meta.kind !== "string") {
      continue;
    }
    const dir = path.dirname(file);
    assets.set(meta.id, {
      id: meta.id,
      kind: meta.kind,
      version: typeof meta.version === "string" ? meta.version : "0.0.0",
      label: typeof meta.label === "string" ? meta.label : meta.id,
      dir,
      entry: typeof meta.entry === "string" ? meta.entry : ".",
      meta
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

function mergeDefinition(
  name: string,
  root: Record<string, unknown>,
  source: Record<string, unknown>
): PlatformModuleDefinition {
  const rootParams = (root.params ?? {}) as Record<string, unknown>;
  return {
    schemaVersion: typeof source.schemaVersion === "number" ? source.schemaVersion : 1,
    id: String(root.id ?? source.id ?? name),
    kind: String(root.kind ?? source.kind ?? "") as PlatformModuleDefinition["kind"],
    version: String(root.version ?? source.version ?? "0.0.0"),
    label: String(source.label ?? rootParams.label ?? root.id ?? name),
    description: typeof source.description === "string" ? source.description : undefined,
    enabled: source.enabled !== false,
    priority: typeof source.priority === "number" ? source.priority : 100,
    entry: String(root.entry ?? source.entry ?? ""),
    protocolRange: String(root.protocolRange ?? source.protocolRange ?? "*"),
    layer: (root.layer === "game" ? "game" : "platform") as "platform" | "game",
    executor: source.executor as PlatformModuleDefinition["executor"],
    assets: source.assets as PlatformModuleDefinition["assets"],
    params: (source.params ?? root.params) as PlatformModuleDefinition["params"],
    steps: Array.isArray(source.steps)
      ? (source.steps as PlatformModuleDefinition["steps"])
      : [],
    permissions: Array.isArray(source.permissions)
      ? (source.permissions as string[])
      : Array.isArray(root.permissions)
        ? (root.permissions as string[])
        : [],
    ui: (source.ui ?? root.ui) as PlatformModuleDefinition["ui"]
  };
}

function validate(
  definition: PlatformModuleDefinition,
  dir: string,
  assets: Map<string, AssetPackage>
): { status: PlatformModuleStatus; reasons: string[] } {
  if (!isPlatformModuleKind(definition.kind)) {
    return { status: "invalid-kind", reasons: [`未知 kind: ${definition.kind}`] };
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
  // Modules are pure JSON: availability depends on a valid definition (kind +
  // every step op present in the runtime op table), never on a build artifact.
  const sourceFile = path.join(dir, "src", "module.json");
  if (!fs.existsSync(sourceFile)) {
    return { status: "unavailable", reasons: [`模组定义缺失: src/module.json`] };
  }
  return { status: "available", reasons: [] };
}

/**
 * Scan `platform-modules/*\/module.json`, merge the package's
 * `src/module.json`, validate, and register by kind.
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
    const rootManifest = readJson(path.join(dir, "module.json"));
    if (!rootManifest) {
      continue;
    }
    const sourceFile = path.join(dir, "src", "module.json");
    const source = fs.existsSync(sourceFile) ? readJson(sourceFile) ?? {} : {};
    const definition = mergeDefinition(entry.name, rootManifest, source);
    const { status, reasons } = validate(definition, dir, assets);
    const record: PlatformModuleRecord = { definition, status, reasons, dir };
    definitions.set(definition.id, record);
    registry.register(definition, status, reasons);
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
