import type { PlatformModuleDefinition } from "gm-protocol";

/**
 * Merge a package's root `module.json` (identity) with its `src/module.json`
 * (behaviour) into the shape `runModule` expects. Kept pure so package entry
 * shells can bundle their own definition without reaching into the daemon.
 */
export function mergeModuleDefinition(
  root: Record<string, unknown>,
  source: Record<string, unknown>,
  fallbackId: string
): PlatformModuleDefinition {
  const rootParams = (root.params ?? {}) as Record<string, unknown>;
  return {
    schemaVersion: typeof source.schemaVersion === "number" ? source.schemaVersion : 1,
    id: String(root.id ?? source.id ?? fallbackId),
    kind: String(root.kind ?? source.kind ?? "") as PlatformModuleDefinition["kind"],
    version: String(root.version ?? source.version ?? "0.0.0"),
    label: String(source.label ?? rootParams.label ?? root.id ?? fallbackId),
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
