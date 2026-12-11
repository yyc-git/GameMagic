import type { ModContext } from "gm-protocol";
import {
  mergeModuleDefinition,
  runModule,
  type ModuleRunResult
} from "../../../packages/gm-flow-runtime/src";
import root from "../module.json";
import source from "./module.json";

const definition = mergeModuleDefinition(
  root as Record<string, unknown>,
  source as Record<string, unknown>,
  "platform-run"
);

export async function run(ctx: ModContext): Promise<ModuleRunResult & { url?: string }> {
  const result = await runModule(definition, ctx, {});
  const reported = result.state.reported as { url?: string } | undefined;
  return { ...result, url: reported?.url };
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "platform-run activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
