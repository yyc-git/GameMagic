/**
 * Public platform module contract (v0.2c). The kernel only ever selects a
 * module by kind; concrete module ids live in `platform-modules/*`, never in
 * `packages/gm-*\/src`.
 */
export const PLATFORM_MODULE_KINDS = [
  "platform.project",
  "platform.edit",
  "platform.run"
] as const;

export type PlatformModuleKind = (typeof PLATFORM_MODULE_KINDS)[number];

export function isPlatformModuleKind(value: string): value is PlatformModuleKind {
  return (PLATFORM_MODULE_KINDS as readonly string[]).includes(value);
}

/**
 * Fixed capability table for `steps[].op`. A definition referencing an op that
 * is not listed here is rejected (`invalid-op`) instead of failing at runtime.
 */
export const PLATFORM_OPS = [
  "project.validate",
  "asset.instantiate",
  "project.verifyScaffold",
  "project.commit",
  "edit.matchCapability",
  "edit.generatePatch",
  "cage.static",
  "preview.start",
  "assert.product",
  "review.adapt",
  "review.code",
  "review.regress",
  "proc.launch",
  "health.check",
  "verify.smoke",
  "run.report"
] as const;

export type PlatformOp = (typeof PLATFORM_OPS)[number];

export function isPlatformOp(value: string): value is PlatformOp {
  return (PLATFORM_OPS as readonly string[]).includes(value);
}

export type PlatformModuleStatus =
  | "available"
  | "unavailable"
  | "invalid-kind"
  | "duplicate"
  | "asset-missing"
  | "incompatible"
  | "invalid-op";

export interface PlatformModuleStepWhen {
  param: string;
  equals: string | number | boolean;
}

export interface PlatformModuleStep {
  id: string;
  title: string;
  op: string;
  required?: boolean;
  when?: PlatformModuleStepWhen;
  onError?: "abort" | "continue" | "retry";
  timeoutMs?: number;
  params?: Record<string, unknown>;
}

export interface PlatformModuleExecutor {
  entry?: string;
  exports?: Record<string, string>;
}

export interface PlatformModuleDefinition {
  schemaVersion: number;
  id: string;
  kind: PlatformModuleKind;
  version: string;
  label: string;
  description?: string;
  enabled?: boolean;
  priority?: number;
  entry: string;
  protocolRange: string;
  layer: "platform" | "game";
  executor?: PlatformModuleExecutor;
  assets?: Record<string, string>;
  params?: Record<string, unknown>;
  steps: PlatformModuleStep[];
  permissions?: string[];
  ui?: { action?: boolean; panel?: string | null; order?: number };
}

/** RPC-visible summary: kind + id + label only; no internals, no paths. */
export interface PlatformModuleSummary {
  id: string;
  label: string;
  status: PlatformModuleStatus;
}

export interface PlatformModulesView {
  kinds: Record<string, PlatformModuleSummary[]>;
  missing: string[];
}

/** One asset package discovered under `asset-lib/<kind>/<dir>/asset.json`. */
export interface AssetPackage {
  id: string;
  kind: string;
  version: string;
  label: string;
  dir: string;
  entry: string;
  meta: Record<string, unknown>;
}
