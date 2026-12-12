import type { ModContext, PlatformModuleDefinition } from "gm-protocol";
import { type ModuleRunResult, runModule } from "../executor";

export interface ProjectRunResult extends ModuleRunResult {
  id?: string;
  checkpoints?: unknown;
}

/**
 * The `platform.project` kind executor. Derives the module params from the
 * context project (so callers that only pass a context still work) and runs
 * the full validate -> instantiate -> verifyScaffold -> commit pipeline.
 */
export function createProjectKind(definition: PlatformModuleDefinition): {
  run(ctx: ModContext, params?: Record<string, unknown>): Promise<ProjectRunResult>;
} {
  return {
    async run(ctx, params) {
      const input = {
        name: ctx.project.name ?? ctx.project.id,
        requirement: ctx.project.requirement ?? "",
        ...(params ?? {})
      };
      const result = await runModule(definition, ctx, input);
      const checkpointSeq = result.state.checkpointSeq;
      return {
        ...result,
        id: ctx.project.id,
        checkpoints:
          typeof checkpointSeq === "number"
            ? [{ seq: checkpointSeq, step: definition.steps.length - 1, label: "scaffold" }]
            : undefined
      };
    }
  };
}
