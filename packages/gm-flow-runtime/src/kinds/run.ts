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
      const result = await runModule(definition, ctx, params ?? {});
      const reported = result.state.reported as
        | { url?: string; pid?: number; jobId?: string }
        | undefined;
      return { ...result, url: reported?.url, pid: reported?.pid, jobId: reported?.jobId };
    }
  };
}
