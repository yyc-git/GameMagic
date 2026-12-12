export const GM_PROTOCOL_VERSION = "0.2.0";
export const META_DIR = ".gamemagic";
export const PATH_ROOTS = ["project", "template", "work"] as const;
export const DEFAULT_HERMES_TIMEOUT_MS = 600000;

/**
 * Platform module kinds. The kind enum itself is a shared primitive: every
 * kind-specific protocol package references it, so it lives here rather than in
 * any single kind's package.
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
 * A cage gate result is part of the shared RPC contract: `work.apply` records
 * the seven-gate result on its event payload (`WorkApplyParams.checks`), so the
 * shape lives in the shared protocol rather than in the edit package.
 */
export type CageCheckId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface CageCheck {
  id: CageCheckId;
  name: string;
  ok: boolean;
  detail: string;
  /**
   * True when the gate was intentionally not executed (e.g. the project has no
   * test script at all). A skipped gate does not block apply, but it must never
   * be reported as if the check actually ran (audit N6).
   */
  skipped?: boolean;
}