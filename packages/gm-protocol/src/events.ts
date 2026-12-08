export type GmEventType =
  | "task.started"
  | "task.done"
  | "task.undo"
  | "task.redo"
  | "step.done"
  | "project.created"
  | "project.revoked"
  | "run.started"
  | "run.stopped"
  | "deploy.started"
  | "deploy.done"
  | "deploy.failed"
  | "error.create"
  | "error.run"
  | "error.deploy"
  | "error.rpc"
  | "ai.run.started"
  | "ai.run.finished"
  | "ai.run.failed"
  | "ai.patch.ready"
  | "ai.patch.applied"
  | "ai.patch.failed"
  | "ai.patch.discarded"
  | "cage.check"
  | "cage.passed"
  | "cage.blocked"
  | "agent.provision.requested"
  | "agent.provision.ready";

export interface GmEvent {
  seq: number;
  v: 1;
  ts: string;
  actor: string;
  type: GmEventType;
  payload: Record<string, unknown>;
}

export interface StreamMessage {
  projectId: string;
  event: GmEvent;
}
