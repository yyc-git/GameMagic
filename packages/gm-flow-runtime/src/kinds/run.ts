import type { ModContext, PlatformModuleDefinition } from "gm-protocol";
import { type ModuleRunResult, runModule } from "../executor";

export interface RunKindResult extends ModuleRunResult {
  url?: string;
  pid?: number;
  jobId?: string;
}

/**
 * The `platform.run` kind executor. Runs launch -> health -> (smoke) -> report
 * and surfaces the reported URL for the caller/preview.
 */
export function createRunKind(definition: PlatformModuleDefinition): {
  run(ctx: ModContext, params?: Record<string, unknown>): Promise<RunKindResult>;
} {
  return {
    async run(ctx, params) {
      await ctx.append("task.started", {
        flow: "run",
        steps: definition.steps.map((step) => step.id)
      });
      const result = await runModule(definition, ctx, params ?? {});
      const reported = result.state.reported as
        | { url?: string; pid?: number; jobId?: string }
        | undefined;
      if (result.ok && reported?.url) {
        await ctx.append("run.started", {
          url: reported.url,
          pid: reported.pid,
          jobId: reported.jobId
        });
        await ctx.append("task.done", {});
      }
      return { ...result, url: reported?.url, pid: reported?.pid, jobId: reported?.jobId };
    }
  };
}
