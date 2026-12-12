import type { ModContext, PlatformModuleDefinition } from "gm-protocol";
import type { ModuleRunResult } from "../executor";
import { loadKindDefinition } from "./definitions";
import { createEditKind, type EditProposalResult } from "./edit";
import { createProjectKind, type ProjectRunResult } from "./project";
import { createRunKind, type RunKindResult } from "./run";

/** Package directory (under `platform-modules/`) that owns each kind. */
export const KIND_PACKAGES: Record<string, string> = {
  "platform.project": "platform-project",
  "platform.edit": "platform-edit",
  "platform.run": "platform-run"
};

export interface KindInput {
  /** `run` for the full step list; edit also supports proposal/apply actions. */
  action?: "run" | "applyProposal" | "apply" | "discard";
  params?: Record<string, unknown>;
  initialState?: Record<string, unknown>;
  runId?: string;
}

/**
 * Resolve the default module package for a kind plus its definition from
 * disk. The runtime schedules by *kind*: the entry point is the kind itself,
 * not a free-standing op. A missing definition is a hard error so a caller can
 * never accidentally execute "just the steps it remembers".
 */
export function resolveKind(
  kind: string,
  root?: string
): PlatformModuleDefinition {
  const moduleId = KIND_PACKAGES[kind];
  if (!moduleId) {
    throw Object.assign(new Error(`未知平台种类: ${kind}`), { code: "E_MODULE_KIND_UNAVAILABLE" });
  }
  const definition = loadKindDefinition(moduleId, root);
  if (!definition) {
    throw Object.assign(new Error(`模组定义缺失: ${moduleId}`), {
      code: "E_MODULE_KIND_UNAVAILABLE"
    });
  }
  return definition;
}

/**
 * Generic kind dispatcher. `runKind('platform.edit', ctx, { action, params })`
 * resolves the owning module definition, then runs the kind executor. This is
 * the single execution entry the daemon and UI share.
 */
export async function runKind(
  kind: string,
  ctx: ModContext,
  input: KindInput = {}
): Promise<ModuleRunResult | EditProposalResult | ProjectRunResult | RunKindResult | unknown> {
  const definition = resolveKind(kind);
  if (kind === "platform.edit") {
    const edit = createEditKind(definition);
    const action = input.action ?? "run";
    if (action === "applyProposal") {
      return edit.applyProposal(ctx, input.params?.proposal as never);
    }
    if (action === "apply") {
      return edit.apply(ctx, String(input.runId ?? input.params?.runId ?? ""));
    }
    if (action === "discard") {
      return edit.discard(ctx, String(input.runId ?? input.params?.runId ?? ""));
    }
    return edit.run(ctx, String(input.params?.prompt ?? ""));
  }
  if (kind === "platform.project") {
    return createProjectKind(definition).run(ctx, input.params);
  }
  if (kind === "platform.run") {
    return createRunKind(definition).run(ctx, input.params);
  }
  throw Object.assign(new Error(`未知平台种类: ${kind}`), { code: "E_MODULE_KIND_UNAVAILABLE" });
}

/** Build the kind executors bound to the on-disk definitions (compat surface). */
export function platformKindExecutors(root?: string): {
  project: ReturnType<typeof createProjectKind>;
  edit: ReturnType<typeof createEditKind>;
  run: ReturnType<typeof createRunKind>;
} {
  return {
    project: createProjectKind(resolveKind("platform.project", root)),
    edit: createEditKind(resolveKind("platform.edit", root)),
    run: createRunKind(resolveKind("platform.run", root))
  };
}

export { loadKindDefinition } from "./definitions";
export { createEditKind, type EditProposalResult } from "./edit";
export { createProjectKind, type ProjectRunResult } from "./project";
export { createRunKind, type RunKindResult } from "./run";
