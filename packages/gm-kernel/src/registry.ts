import type { PlatformModuleDefinition, PlatformModuleStatus } from "gm-protocol";
import { PLATFORM_MODULE_KINDS } from "gm-protocol";

export interface PlatformModuleRegistration {
  definition: PlatformModuleDefinition;
  status: PlatformModuleStatus;
  reasons: string[];
  /**
   * Where the behaviour definition lives on disk. The runtime re-reads this so
   * execution is driven by the registered implementation, never a hard-coded
   * package name. Absent for purely in-memory test registrations.
   */
  definitionPath?: string;
  /** The package manifest that supplies identity (id/kind/entry). */
  rootManifestPath?: string;
}

export interface PlatformResolveResult {
  module?: PlatformModuleDefinition;
  alternates: PlatformModuleDefinition[];
  error?: {
    code: "E_MODULE_KIND_UNAVAILABLE" | "E_MODULE_NOT_FOUND";
    message: string;
  };
}

function priorityOf(definition: PlatformModuleDefinition): number {
  return typeof definition.priority === "number" ? definition.priority : 100;
}

function isEnabled(definition: PlatformModuleDefinition): boolean {
  return definition.enabled !== false;
}

function rank(registration: PlatformModuleRegistration): number {
  const usable = registration.status === "available" && isEnabled(registration.definition) ? 1 : 0;
  return usable * 1000000 + priorityOf(registration.definition);
}

/**
 * Pure in-memory registry: `kind -> moduleId[]`. No fs, no business words.
 * The daemon scans packages and feeds definitions in; callers only ask for a
 * kind.
 */
export class PlatformModuleRegistry {
  private readonly entries = new Map<string, PlatformModuleRegistration>();
  private readonly missing = new Set<string>();

  register(
    definition: PlatformModuleDefinition,
    status: PlatformModuleStatus = "available",
    reasons: string[] = [],
    paths: Pick<PlatformModuleRegistration, "definitionPath" | "rootManifestPath"> = {}
  ): void {
    const next: PlatformModuleRegistration = { definition, status, reasons, ...paths };
    const existing = this.entries.get(definition.id);
    if (existing && rank(existing) >= rank(next)) {
      return;
    }
    this.entries.set(definition.id, next);
    if (status === "available") {
      this.missing.delete(definition.kind);
    }
  }

  list(kind?: string): PlatformModuleRegistration[] {
    const all = [...this.entries.values()].filter(
      (item) => kind === undefined || item.definition.kind === kind
    );
    all.sort((left, right) => {
      const byPriority = priorityOf(right.definition) - priorityOf(left.definition);
      if (byPriority !== 0) {
        return byPriority;
      }
      return left.definition.id.localeCompare(right.definition.id);
    });
    return all;
  }

  resolve(kind: string, id?: string): PlatformResolveResult {
    if (id) {
      const exact = this.entries.get(id);
      if (!exact) {
        return {
          alternates: [],
          error: { code: "E_MODULE_NOT_FOUND", message: `未找到模组: ${id}` }
        };
      }
      const alternates = this.usable(kind).filter((item) => item.id !== id);
      return { module: exact.definition, alternates };
    }
    const usable = this.usable(kind);
    if (usable.length === 0) {
      this.missing.add(kind);
      return {
        alternates: [],
        error: {
          code: "E_MODULE_KIND_UNAVAILABLE",
          message: `该类能力尚未安装: ${kind}`
        }
      };
    }
    this.missing.delete(kind);
    return { module: usable[0], alternates: usable.slice(1) };
  }

  defaultOf(kind: string): PlatformModuleDefinition | undefined {
    return this.resolve(kind).module;
  }

  alternatesOf(kind: string): PlatformModuleDefinition[] {
    return this.usable(kind).slice(1);
  }

  kinds(): string[] {
    const found = new Set<string>();
    for (const registration of this.entries.values()) {
      if (registration.status === "available" && isEnabled(registration.definition)) {
        found.add(registration.definition.kind);
      }
    }
    return [...found].sort();
  }

  missingKinds(candidates: readonly string[] = []): string[] {
    const found = new Set(this.missing);
    for (const kind of candidates) {
      if (this.usable(kind).length === 0) {
        found.add(kind);
      }
    }
    return [...found].sort();
  }

  standardMissingKinds(): string[] {
    return this.missingKinds(PLATFORM_MODULE_KINDS).filter((kind) =>
      (PLATFORM_MODULE_KINDS as readonly string[]).includes(kind)
    );
  }

  private usable(kind: string): PlatformModuleDefinition[] {
    return this.list(kind)
      .filter((item) => item.status === "available" && isEnabled(item.definition))
      .map((item) => item.definition);
  }
}
