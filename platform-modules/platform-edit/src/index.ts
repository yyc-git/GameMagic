import type {
  ModContext,
  PlatformModuleDefinition,
  WorkDiffResult
} from "gm-protocol";
import { RPC } from "gm-protocol";
import {
  mergeModuleDefinition,
  runModule,
  type ActionProposal
} from "../../../packages/gm-flow-runtime/src";
import root from "../module.json";
import source from "./module.json";

const definition = mergeModuleDefinition(
  root as Record<string, unknown>,
  source as Record<string, unknown>,
  "platform-edit"
);

const proposals = new Map<string, ActionProposal>();
const diffs = new Map<string, WorkDiffResult>();

function phase(ids: string[]): PlatformModuleDefinition {
  const wanted = new Set(ids);
  return {
    ...definition,
    steps: definition.steps.filter((step) => wanted.has(step.id))
  };
}

function promptOf(ctx: ModContext): string {
  return ctx.project.requirement ?? "";
}

interface ProposalResult {
  ok: boolean;
  runId?: string;
  proposal?: ActionProposal;
  diff?: WorkDiffResult;
  classification?: string;
  error?: string;
  hint?: string;
}

export async function run(ctx: ModContext, prompt: string): Promise<ProposalResult> {
  const result = await runModule(phase(["capability-match"]), ctx, { prompt });
  const proposal = result.state.proposal as ActionProposal | undefined;
  return {
    ok: result.ok && Boolean(proposal),
    proposal,
    classification: result.error?.code,
    error: result.error?.message,
    hint: result.error?.message
  };
}

export async function applyProposal(
  ctx: ModContext,
  proposal: ActionProposal
): Promise<ProposalResult> {
  const result = await runModule(
    phase(["generate-patch"]),
    ctx,
    { prompt: promptOf(ctx) },
    { initialState: { proposal } }
  );
  const runId = typeof result.state.runId === "string" ? result.state.runId : "";
  const diff = result.state.diff as WorkDiffResult | undefined;
  if (!result.ok || !runId) {
    return {
      ok: false,
      runId,
      classification: result.error?.code,
      error: result.error?.message,
      hint: result.error?.message
    };
  }
  proposals.set(runId, proposal);
  if (diff) {
    diffs.set(runId, diff);
  }
  return { ok: true, runId, diff, proposal };
}

export async function apply(ctx: ModContext, runId: string): Promise<ProposalResult> {
  const proposal = proposals.get(runId);
  if (!proposal) {
    return { ok: false, runId, error: "没有待应用的改动提案" };
  }
  const result = await runModule(
    phase([
      "cage-static",
      "preview-start",
      "assert-bdd",
      "review-adapt",
      "review-code",
      "review-regress"
    ]),
    ctx,
    { prompt: promptOf(ctx), verify: "bdd" },
    {
      initialState: {
        runId,
        proposal,
        diff: diffs.get(runId)
      }
    }
  );
  proposals.delete(runId);
  diffs.delete(runId);
  return {
    ok: result.ok,
    runId,
    classification: result.error?.code,
    error: result.error?.message
  };
}

export async function discard(ctx: ModContext, runId: string): Promise<unknown> {
  proposals.delete(runId);
  diffs.delete(runId);
  return ctx.rpc.call(RPC.work.discard, { projectId: ctx.project.id, runId });
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "platform-edit activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
