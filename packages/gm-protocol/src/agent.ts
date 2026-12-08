import type { HermesClassification, HermesRunResult } from "./rpc";

export interface AgentTask {
  projectId: string;
  prompt: string;
  runId?: string;
  timeoutMs?: number;
}

export type AgentEvent =
  | { type: "started"; runId: string }
  | { type: "finished"; result: HermesRunResult }
  | { type: "failed"; classification: HermesClassification; message: string };

export interface AgentAdapter {
  readonly id: string;
  run(task: AgentTask): AsyncIterable<AgentEvent>;
}
