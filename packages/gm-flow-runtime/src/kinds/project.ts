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
      await ctx.append("task.started", {
        flow: "new",
        steps: definition.steps.map((step) => step.id)
      });
      const result = await runModule(definition, ctx, input);
      if (result.ok) {
        await ctx.append("task.done", {});
      }
      const checkpoints = Array.isArray(result.state.checkpoints)
        ? (result.state.checkpoints as unknown[])
        : undefined;
      return {
        ...result,
        id: ctx.project.id,
        checkpoints
      };
    }
  };
}
