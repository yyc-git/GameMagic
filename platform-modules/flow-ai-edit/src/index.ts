import type {
  AgentAdapter,
  AgentEvent,
  AgentTask,
  AiTrace,
  HermesClassification,
  HermesRunResult,
  ModContext,
  WorkApplyResult,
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
  const created = await ctx.rpc.call<{ runId: string }>(RPC.work.create, { projectId });
  const runId = created.runId;
  await ctx.append("ai.run.started", { runId, prompt });

  const result = await ctx.rpc.call<HermesRunResult>(RPC.hermes.run, {
    projectId,
    prompt,
    runId
  });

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

export async function apply(
  ctx: ModContext,
  runId: string,
  paths?: string[]
): Promise<WorkApplyResult> {
  return ctx.rpc.call<WorkApplyResult>(RPC.work.apply, {
    projectId: ctx.project.id,
    runId,
    paths,
    mode: "whole-file"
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
