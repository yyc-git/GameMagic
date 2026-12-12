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