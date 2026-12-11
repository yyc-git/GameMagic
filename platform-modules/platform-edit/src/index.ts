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

// In-memory cache only. The work copy on disk is the source of truth: a page
// refresh (or a new daemon worker) must still be able to apply a proposal.
const proposals = new Map<string, ActionProposal>();
const PROPOSAL_FILE = ".gamemagic/proposal.json";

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

/**
 * The proposal lives under the run's own `.gamemagic/` folder. That folder is
 * excluded from `work.diff`, so persisting it can never leak into the patch.
 */
async function saveProposal(
  ctx: ModContext,
  runId: string,
  proposal: ActionProposal
): Promise<void> {
  await ctx.rpc.call(RPC.fs.write, {
    ref: {
      root: "work",
      projectId: ctx.project.id,
      runId,
      path: PROPOSAL_FILE
    },
    content: JSON.stringify(proposal, null, 2)
  });
}

async function loadProposal(
  ctx: ModContext,
  runId: string
): Promise<ActionProposal | undefined> {
  try {
    const read = await ctx.rpc.call<{ content: string }>(RPC.fs.read, {
      ref: {
        root: "work",
        projectId: ctx.project.id,
        runId,
        path: PROPOSAL_FILE
      }
    });
    return JSON.parse(read.content) as ActionProposal;
  } catch {
    return undefined;
  }
}

async function removeProposal(ctx: ModContext, runId: string): Promise<void> {
  try {
    await ctx.rpc.call(RPC.fs.rm, {
      ref: {
        root: "work",
        projectId: ctx.project.id,
        runId,
        path: ".gamemagic"
      },
      recursive: true
    });
  } catch {
    // The work copy may already be gone; nothing left to clean up.
  }
}

interface ProposalResult {
  ok: boolean;
  runId?: string;
  proposal?: ActionProposal;
  diff?: WorkDiffResult;
  classification?: string;
  error?: string;
  hint?: string;
  blockedAt?: number | null;
  checks?: unknown;
  testVerified?: boolean;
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
  try {
    await saveProposal(ctx, runId, proposal);
  } catch (err) {
    proposals.delete(runId);
    return {
      ok: false,
      runId,
      classification: "E_EDIT_PROPOSAL_UNPERSISTED",
      error: `提案无法持久化: ${err instanceof Error ? err.message : String(err)}`
    };
  }
  proposals.set(runId, proposal);
  return { ok: true, runId, diff, proposal };
}

function failureGate(result: { error?: { detail?: unknown } }): {
  blockedAt?: number | null;
  checks?: unknown;
} {
  const detail = result.error?.detail;
  if (!detail || typeof detail !== "object") {
    return {};
  }
  const record = detail as Record<string, unknown>;
  return {
    blockedAt: typeof record.blockedAt === "number" ? record.blockedAt : null,
    checks: Array.isArray(record.checks) ? record.checks : undefined
  };
}

export async function apply(ctx: ModContext, runId: string): Promise<ProposalResult> {
  // Cache first (fast path), then rebuild from the persisted work copy. This is
  // the refresh-safe path: the module-level Map is never the only source.
  const proposal = proposals.get(runId) ?? (await loadProposal(ctx, runId));
  if (!proposal) {
    return { ok: false, runId, error: "没有待应用的改动提案" };
  }
  let diff: WorkDiffResult;
  try {
    diff = await ctx.rpc.call<WorkDiffResult>(RPC.work.diff, {
      projectId: ctx.project.id,
      runId
    });
  } catch (err) {
    return {
      ok: false,
      runId,
      error: `改动副本不可用: ${err instanceof Error ? err.message : String(err)}`
    };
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
        diff
      }
    }
  );
  proposals.delete(runId);
  await removeProposal(ctx, runId);
  const gate = failureGate(result);
  return {
    ok: result.ok,
    runId,
    classification: result.error?.code,
    error: result.error?.message,
    ...gate,
    testVerified:
      typeof result.state.testVerified === "boolean" ? result.state.testVerified : undefined
  };
}

export async function discard(ctx: ModContext, runId: string): Promise<unknown> {
  proposals.delete(runId);
  await removeProposal(ctx, runId);
  return ctx.rpc.call(RPC.work.discard, { projectId: ctx.project.id, runId });
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "platform-edit activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
