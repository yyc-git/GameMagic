import type {
  AgentAdapter,
  AgentEvent,
  AgentTask,
  AiTrace,
  CageSpec,
  HermesClassification,
  HermesRunResult,
  ModContext,
  Patch,
  WorkCageApplyResult,
  WorkDiffResult
} from "gm-protocol";
import { normalizeTrace, RPC } from "gm-protocol";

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
  runId: string;
  sessionId?: string;
  classification?: HermesClassification;
  error?: string;
  trace?: AiTrace;
  diff?: WorkDiffResult;
}

export async function run(ctx: ModContext, prompt: string): Promise<AiEditResult> {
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
