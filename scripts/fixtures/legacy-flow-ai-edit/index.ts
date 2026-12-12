import type {
  AgentAdapter,
  AgentEvent,
  AgentTask,
  AiTrace,
  HermesClassification,
  HermesRunResult,
  ModContext,
  WorkDiffResult
} from "gm-protocol";
import type { CageSpec, Patch, WorkCageApplyResult } from "gm-protocol-edit";
import { normalizeTrace, RPC } from "gm-protocol";
import rawRules from "./capability-rules.json";
import {
  applyProposalToHtml,
  buildProposal,
  matchCapability,
  proposalErrorMessage,
  type ActionProposal,
  type CapabilityErrorCode,
  type CapabilityMatch,
  type CapabilityRules
} from "./capability";

const CAPABILITY_RULES = rawRules as CapabilityRules;

const FATAL: HermesClassification[] = [
  "hermes_missing",
  "timeout",
  "nonzero_exit",
  "no_session",
  "empty_messages",
  "path_escape"
];

export interface AiEditResult {
  ok: boolean;
  runId?: string;
  sessionId?: string;
  /** HermesClassification 之外，平台层可产生自己的分类（如 capability 错误码）。 */
  classification?: HermesClassification | CapabilityErrorCode | "no_changes";
  error?: string;
  hint?: string;
  trace?: AiTrace;
  diff?: WorkDiffResult;
  proposal?: ActionProposal;
}

/**
 * Step 1 of the feature flow: match the user's natural-language request against
 * the positive capability list and return a proposal. No copy is created and
 * hermes is never called with the raw prompt — unmatched requests are rejected
 * with a readable hint instead of being guessed at.
 */
export async function run(ctx: ModContext, prompt: string): Promise<AiEditResult> {
  const result = matchCapability(prompt, CAPABILITY_RULES);
  if (!result.ok) {
    const failure = result as { ok: false; code: CapabilityErrorCode; hint: string };
    return {
      ok: false,
      classification: failure.code,
      error: proposalErrorMessage(failure.code, failure.hint),
      hint: failure.hint
    };
  }
  const proposal = buildProposal((result as { ok: true; match: CapabilityMatch }).match, CAPABILITY_RULES);
  if (!proposal) {
    return {
      ok: false,
      classification: "E_CAPABILITY_UNMATCHED",
      error: proposalErrorMessage("E_CAPABILITY_UNMATCHED", CAPABILITY_RULES.unmatchedHint),
      hint: CAPABILITY_RULES.unmatchedHint
    };
  }
  return { ok: true, proposal };
}

/**
 * Step 2 of the feature flow: after the user confirms the proposal, create a
 * work copy and generate the patch deterministically from the capability
 * template. No LLM is involved — preview is exactly what lands in the copy.
 */
export async function applyProposal(ctx: ModContext, proposal: ActionProposal): Promise<AiEditResult> {
  const projectId = ctx.project.id;
  let runId = "";
  try {
    const created = await ctx.rpc.call<{ runId: string }>(RPC.work.create, { projectId });
    runId = created.runId;
    const read = await ctx.rpc.call<{ content: string }>(RPC.fs.read, {
      ref: { root: "work", projectId, runId, path: proposal.target.file }
    });
    const transformed = applyProposalToHtml(read.content, proposal);
    if (!transformed.ok) {
      const failure = transformed as { ok: false; code: CapabilityErrorCode; error: string };
      await discardRun(ctx, runId);
      return {
        ok: false,
        runId,
        classification: failure.code,
        error: failure.error,
        hint: failure.error
      };
    }
    await ctx.rpc.call(RPC.fs.write, {
      ref: { root: "work", projectId, runId, path: proposal.target.file },
      content: (transformed as { ok: true; html: string }).html
    });
    const diff = await ctx.rpc.call<WorkDiffResult>(RPC.work.diff, { projectId, runId });
    if (!diff.files.length) {
      await discardRun(ctx, runId);
      return {
        ok: false,
        runId,
        classification: "no_changes",
        error: "没有可应用的改动",
        hint: "页面中没有可删除的目标文字"
      };
    }
    await ctx.append("ai.patch.ready", { runId, files: diff.files.map((file) => file.path) });
    return { ok: true, runId, diff, proposal };
  } catch (err) {
    if (runId) {
      await discardRun(ctx, runId);
    }
    return {
      ok: false,
      runId,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

async function discardRun(ctx: ModContext, runId: string): Promise<void> {
  try {
    await ctx.rpc.call(RPC.work.discard, { projectId: ctx.project.id, runId });
  } catch {
    // Best effort: a missing copy is already the desired end state.
  }
}

/** 旧实现保留在此作参考；不导出，确保没有任何生产路径能调用它。 */
async function runLegacyFreeform(
  ctx: ModContext,
  prompt: string
): Promise<AiEditResult> {
  const projectId = ctx.project.id;

  // 副本由 hermes.run 统一创建（只有它需要 workDir 作为 cwd）。
  // 这里绝不能先建一次：hermes 内部会用同一个 runId 再建，撞上刚建的目录，
  // 必然报 E_CONFLICT「副本已存在」（2026-12-09 M 阶段实测必现）。
  const result = await ctx.rpc.call<HermesRunResult>(RPC.hermes.run, {
    projectId,
    prompt
  });
  const runId = result.runId;
  await ctx.append("ai.run.started", { runId, prompt });

  if (result.classification && FATAL.includes(result.classification)) {
    await ctx.append("ai.run.failed", { runId, reason: result.classification });
    return {
      ok: false,
      runId,
      sessionId: result.sessionId,
      classification: result.classification,
      error: `hermes 运行失败: ${result.classification}`
    };
  }

  const trace = normalizeTrace(result.messages);
  trace.runId = runId;
  trace.sessionId = result.sessionId ?? "";

  const diff = await ctx.rpc.call<WorkDiffResult>(RPC.work.diff, { projectId, runId });
  if (!diff.files.length) {
    await ctx.append("ai.run.finished", { runId, classification: "no_changes" });
    return { ok: false, runId, sessionId: result.sessionId, classification: "no_changes", error: "hermes 未改动任何文件", trace, diff };
  }

  await ctx.append("ai.patch.ready", { runId, files: diff.files.map((file) => file.path) });
  return { ok: true, runId, sessionId: result.sessionId, trace, diff };
}

/**
 * Production apply path. The UI "apply" button lands here, and it MUST go
 * through the seven-gate cage — never straight to work.apply (audit #2).
 *
 * The flow owns the task declaration: scope is the set of files the agent
 * actually changed in the work copy, which the platform then validates with
 * the same cage used by every other writer.
 */
export async function apply(
  ctx: ModContext,
  runId: string,
  paths?: string[]
): Promise<WorkCageApplyResult> {
  const projectId = ctx.project.id;
  const diff = await ctx.rpc.call<WorkDiffResult>(RPC.work.diff, { projectId, runId });
  // N1: deletions are first-class patch entries, never inferred from the diff
  // by work.apply. Every change the diff reports is declared in the patch so
  // the seven gates can see deletions too; `paths`, when given, becomes the
  // allowed scope, so any extra diff entry is caught by gate #2.
  const declared = paths ? new Set(paths) : null;
  const scope = declared ? paths : diff.files.map((file) => file.path);

  const files: Patch["files"] = [];
  for (const file of diff.files) {
    if (file.status === "deleted") {
      files.push({ path: file.path, delete: true });
      continue;
    }
    const read = await ctx.rpc.call<{ content: string }>(RPC.fs.read, {
      ref: { root: "work", projectId, runId, path: file.path }
    });
    files.push({ path: file.path, content: read.content });
  }
  const patch: Patch = {
    files,
    summary: `AI edit apply (${runId})`
  };
  const spec: CageSpec = {
    scope,
    mechanismPaths: [],
    dependenciesLocked: true,
    mustTouch: scope,
    runtime: { path: "index.html", selector: "body" }
  };
  return ctx.rpc.call<WorkCageApplyResult>(RPC.work.cageApply, {
    projectId,
    runId,
    spec,
    patch
  });
}

export async function discard(ctx: ModContext, runId: string): Promise<{ ok: true }> {
  return ctx.rpc.call<{ ok: true }>(RPC.work.discard, {
    projectId: ctx.project.id,
    runId
  });
}

export function createHermesAdapter(rpc: ModContext["rpc"]): AgentAdapter {
  return {
    id: "hermes",
    async *run(task: AgentTask): AsyncIterable<AgentEvent> {
      const runId = task.runId ?? `${Date.now()}`;
      yield { type: "started", runId };
      const result = await rpc.call<HermesRunResult>(RPC.hermes.run, {
        projectId: task.projectId,
        prompt: task.prompt,
        timeoutMs: task.timeoutMs,
        runId: task.runId
      });
      if (result.classification && FATAL.includes(result.classification)) {
        yield {
          type: "failed",
          classification: result.classification,
          message: `hermes 运行失败: ${result.classification}`
        };
        return;
      }
      yield { type: "finished", result };
    }
  };
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "flow-ai-edit activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
