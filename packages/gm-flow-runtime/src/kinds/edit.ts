import type { ModContext, PlatformModuleDefinition, WorkDiffResult } from "gm-protocol";
import type { CageSpec, Patch, WorkCageApplyResult } from "gm-protocol-edit";
import { RPC } from "gm-protocol";
import { type ModuleRunResult, runModule } from "../executor";
import type { ActionProposal } from "../ops/capability";

const PROPOSAL_FILE = ".gamemagic/proposal.json";

export interface EditProposalResult {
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

function phase(definition: PlatformModuleDefinition, ids: string[]): PlatformModuleDefinition {
  const wanted = new Set(ids);
  return {
    ...definition,
    steps: definition.steps.filter((step) => wanted.has(step.id))
  };
}

function promptOf(ctx: ModContext): string {
  return ctx.project.requirement ?? "";
}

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

function hintOf(result: { error?: { message?: string; detail?: unknown } }): string | undefined {
  const detail = result.error?.detail;
  if (detail && typeof detail === "object") {
    const hint = (detail as Record<string, unknown>).hint;
    if (typeof hint === "string") {
      return hint;
    }
  }
  return result.error?.message;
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

/**
 * The `platform.edit` kind executor. Behaviour that used to live in the
 * module's hand-written `index.ts` (proposal matching, patch generation,
 * persistence, cage/review apply) now runs here, driven purely by the module
 * definition's `steps[]`.
 */
export function createEditKind(definition: PlatformModuleDefinition): {
  run(ctx: ModContext, prompt: string): Promise<EditProposalResult>;
  applyProposal(ctx: ModContext, proposal: ActionProposal): Promise<EditProposalResult>;
  apply(ctx: ModContext, runId: string, scope?: string[]): Promise<EditProposalResult>;
  discard(ctx: ModContext, runId: string): Promise<unknown>;
  runModule(ctx: ModContext, params: Record<string, unknown>): Promise<ModuleRunResult>;
} {
  const cache = new Map<string, ActionProposal>();

  async function run(ctx: ModContext, prompt: string): Promise<EditProposalResult> {
    const result = await runModule(phase(definition, ["capability-match"]), ctx, { prompt });
    const proposal = result.state.proposal as ActionProposal | undefined;
    return {
      ok: result.ok && Boolean(proposal),
      proposal,
      classification: result.error?.code,
      error: result.error?.message,
      hint: hintOf(result)
    };
  }

  async function applyProposal(
    ctx: ModContext,
    proposal: ActionProposal
  ): Promise<EditProposalResult> {
    const result = await runModule(
      phase(definition, ["generate-patch"]),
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
        hint: hintOf(result)
      };
    }
    try {
      await saveProposal(ctx, runId, proposal);
    } catch (err) {
      cache.delete(runId);
      return {
        ok: false,
        runId,
        classification: "E_EDIT_PROPOSAL_UNPERSISTED",
        error: `提案无法持久化: ${err instanceof Error ? err.message : String(err)}`
      };
    }
    cache.set(runId, proposal);
    return { ok: true, runId, diff, proposal };
  }

  /**
   * Production apply path without a persisted proposal (the work copy already
   * carries the change). Mirrors the legacy flow-edit apply: declare the scope,
   * carry every diff entry in the patch, and let the seven-gate cage decide.
   */
  async function applyDirect(
    ctx: ModContext,
    runId: string,
    scope?: string[]
  ): Promise<EditProposalResult> {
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
    const files: Patch["files"] = [];
    for (const file of diff.files) {
      if (file.status === "deleted") {
        files.push({ path: file.path, delete: true });
        continue;
      }
      const read = await ctx.rpc.call<{ content: string }>(RPC.fs.read, {
        ref: { root: "work", projectId: ctx.project.id, runId, path: file.path }
      });
      files.push({ path: file.path, content: read.content });
    }
    const effectiveScope = scope ?? diff.files.map((file) => file.path);
    const spec: CageSpec = {
      scope: effectiveScope,
      mechanismPaths: [],
      dependenciesLocked: true,
      mustTouch: effectiveScope,
      runtime: { path: "index.html", selector: "body" }
    };
    const patch: Patch = { files, summary: `AI edit apply (${runId})` };
    let applied: WorkCageApplyResult;
    try {
      applied = await ctx.rpc.call<WorkCageApplyResult>(RPC.work.cageApply, {
        projectId: ctx.project.id,
        runId,
        spec,
        patch
      });
    } catch (err) {
      return {
        ok: false,
        runId,
        classification: (err as { code?: string }).code,
        error: err instanceof Error ? err.message : String(err),
        checks: (err as { details?: { checks?: unknown } }).details?.checks
      };
    }
    await removeProposal(ctx, runId);
    cache.delete(runId);
    return {
      ok: applied.ok,
      runId,
      blockedAt: applied.blockedAt,
      checks: applied.checks
    };
  }

  async function apply(
    ctx: ModContext,
    runId: string,
    scope?: string[]
  ): Promise<EditProposalResult> {
    const proposal = cache.get(runId) ?? (await loadProposal(ctx, runId));
    if (!proposal) {
      return applyDirect(ctx, runId, scope);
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
      phase(definition, [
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
          diff,
          ...(scope ? { scope } : {})
        }
      }
    );
    cache.delete(runId);
    await removeProposal(ctx, runId);
    const gate = failureGate(result);
    const stateChecks = Array.isArray(result.state.checks) ? result.state.checks : undefined;
    return {
      ok: result.ok,
      runId,
      classification: result.error?.code,
      error: result.error?.message,
      ...gate,
      ...(gate.checks === undefined && stateChecks ? { checks: stateChecks } : {}),
      testVerified:
        typeof result.state.testVerified === "boolean" ? result.state.testVerified : undefined
    };
  }

  async function discard(ctx: ModContext, runId: string): Promise<unknown> {
    cache.delete(runId);
    await removeProposal(ctx, runId);
    return ctx.rpc.call(RPC.work.discard, { projectId: ctx.project.id, runId });
  }

  function runModuleAll(
    ctx: ModContext,
    params: Record<string, unknown>
  ): Promise<ModuleRunResult> {
    return runModule(definition, ctx, params, {
      initialState: {}
    });
  }

  return { run, applyProposal, apply, discard, runModule: runModuleAll };
}
