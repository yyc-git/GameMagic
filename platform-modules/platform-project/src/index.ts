import type { ModContext } from "gm-protocol";
import { mergeModuleDefinition, runModule } from "../../../packages/gm-flow-runtime/src";
import root from "../module.json";
import source from "./module.json";

const definition = mergeModuleDefinition(
  root as Record<string, unknown>,
  source as Record<string, unknown>,
  "platform-project"
);

export async function run(ctx: ModContext): Promise<unknown> {
  return runModule(definition, ctx, {
    name: ctx.project.name ?? ctx.project.id,
    requirement: ctx.project.requirement ?? ""
  });
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "platform-project activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
