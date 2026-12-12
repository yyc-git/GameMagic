import * as fs from "node:fs";
import type { ModContext, PlatformModuleDefinition } from "gm-protocol";
import type { PlatformModuleRegistry, PlatformModuleRegistration } from "gm-kernel";
import { type ModuleRunResult } from "../executor";
import { mergeModuleDefinition } from "../definition";
import { loadPlatformRegistry } from "../registry";
import { validateDefinition } from "../validate";
import { createEditKind, type EditProposalResult } from "./edit";
import { createProjectKind, type ProjectRunResult } from "./project";
import { createRunKind, type RunKindResult } from "./run";

export interface KindInput {
  /** `run` for the full step list; edit also supports proposal/apply actions. */
  action?: "run" | "applyProposal" | "apply" | "discard";
  params?: Record<string, unknown>;
  initialState?: Record<string, unknown>;
  runId?: string;
}

export interface KindResolveOptions {
  /** Repository root used to load the registry when none is supplied. */
  root?: string;
  /** A registry supplied by the caller (the daemon's live scan). */
  registry?: PlatformModuleRegistry;
}

function readJson(file: string): Record<string, unknown> {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    throw Object.assign(new Error(`无法读取模组定义: ${file}`), {
      code: "E_MODULE_KIND_UNAVAILABLE",
      detail: err instanceof Error ? err.message : String(err)
    });
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch (err) {
    throw Object.assign(new Error(`模组定义解析失败: ${file}`), {
      code: "E_INVALID_MODULE",
      detail: err instanceof Error ? err.message : String(err)
    });
  }
}

function registryFor(options: KindResolveOptions): PlatformModuleRegistry {
  return options.registry ?? loadPlatformRegistry({ repoRoot: options.root }).registry;
}

/**
 * Pick the highest-priority available module for a kind. This is the only
 * selection rule: the runtime knows kinds, never concrete module ids or
 * package names.
 */
function chooseRegistration(
  registry: PlatformModuleRegistry,
  kind: string
): PlatformModuleRegistration {
  const candidates = registry
    .list(kind)
    .filter((item) => item.status === "available" && item.definition.enabled !== false);
  const chosen = candidates[0];
  if (!chosen) {
    throw Object.assign(new Error(`该类能力尚未安装: ${kind}`), {
      code: "E_MODULE_KIND_UNAVAILABLE"
    });
  }
  return chosen;
}

/**
 * Re-read the chosen implementation from the path the registry recorded. A
 * module injected into the registry is therefore what actually executes, not a
 * package name the runtime happens to know.
 */
function readChosenDefinition(chosen: PlatformModuleRegistration): PlatformModuleDefinition {
  if (!chosen.definitionPath) {
    return chosen.definition;
  }
  const source = readJson(chosen.definitionPath);
  const root = chosen.rootManifestPath && fs.existsSync(chosen.rootManifestPath)
    ? readJson(chosen.rootManifestPath)
    : {};
  return mergeModuleDefinition(root, source, chosen.definition.id);
}

function validateChosen(definition: PlatformModuleDefinition): PlatformModuleDefinition {
  const check = validateDefinition(definition);
  if (!check.ok) {
    throw Object.assign(new Error(`模组定义无效: ${definition.id}`), {
      code: "E_INVALID_MODULE",
      detail: check.errors
    });
  }
  return definition;
}

/**
 * Resolve the default module definition for a kind from the registry. Kept for
 * callers that only need the definition (compat surfaces, probes).
 */
export function resolveKind(
  kind: string,
  options: KindResolveOptions = {}
): PlatformModuleDefinition {
  return validateChosen(readChosenDefinition(chooseRegistration(registryFor(options), kind)));
}

type KindExecutor = (
  definition: PlatformModuleDefinition,
  ctx: ModContext,
  input: KindInput
) => Promise<ModuleRunResult | EditProposalResult | ProjectRunResult | RunKindResult | unknown>;

/**
 * Executors are keyed by the *kind contract*, not by an implementation. Which
 * module supplies the steps is always the registry's decision.
 */
const KIND_EXECUTORS: Record<string, KindExecutor> = {
  "platform.edit": async (definition, ctx, input) => {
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
  },
  "platform.project": (definition, ctx, input) =>
    createProjectKind(definition).run(ctx, input.params),
  "platform.run": (definition, ctx, input) => createRunKind(definition).run(ctx, input.params)
};

/**
 * Generic kind dispatcher. It selects the implementation from the registry by
 * kind + priority, reads that implementation's definition from disk, validates
 * it, then runs the kind executor bound to it.
 */
export async function runKind(
  kind: string,
  ctx: ModContext,
  input: KindInput = {},
  options: KindResolveOptions = {}
): Promise<ModuleRunResult | EditProposalResult | ProjectRunResult | RunKindResult | unknown> {
  const chosen = chooseRegistration(registryFor(options), kind);
  const definition = validateChosen(readChosenDefinition(chosen));
  const executor = KIND_EXECUTORS[kind];
  if (!executor) {
    throw Object.assign(new Error(`未知平台种类: ${kind}`), {
      code: "E_MODULE_KIND_UNAVAILABLE"
    });
  }
  return executor(definition, ctx, input);
}

/** Build the kind executors bound to the on-disk definitions (compat surface). */
export function platformKindExecutors(root?: string): {
  project: ReturnType<typeof createProjectKind>;
  edit: ReturnType<typeof createEditKind>;
  run: ReturnType<typeof createRunKind>;
} {
  return {
    project: createProjectKind(resolveKind("platform.project", { root })),
    edit: createEditKind(resolveKind("platform.edit", { root })),
    run: createRunKind(resolveKind("platform.run", { root }))
  };
}

export { createEditKind, type EditProposalResult } from "./edit";
export { createProjectKind, type ProjectRunResult } from "./project";
export { createRunKind, type RunKindResult } from "./run";
