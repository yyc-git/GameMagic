export type GmEventType =
  | "task.started"
  | "task.done"
  | "task.undo"
  | "step.done"
  | "run.started"
  | "project.created"
  | "project.revoked"
  | "project.removed"
  | "error.create"
  | "error.run"
  | "error.deploy";

export interface GmEvent {
  seq: number;
  v: 1;
  ts: string;
  actor: string;
  type: GmEventType;
  payload: Record<string, unknown>;
}

export interface ModuleManifest {
  id: string;
  kind: string;
  layer: string;
  entry: string;
  params?: Record<string, unknown>;
}

export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: string;
  requirement?: string;
}

export interface HermesStatus {
  available: boolean;
  version: string;
}

export interface HealthResponse {
  ok: true;
  hermes: HermesStatus;
}

export interface RunResult {
  url: string;
  pid?: number;
}

export interface ShipResult {
  ok: boolean;
  url: string;
  error?: string;
  hint?: string;
}

export interface StreamMessage {
  projectId: string;
  event: GmEvent;
}
