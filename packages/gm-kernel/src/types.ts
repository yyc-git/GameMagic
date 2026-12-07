export interface Store {
  root: string;
  metaDir: string;
}

export interface KernelEvent {
  seq: number;
  v: 1;
  ts: string;
  actor: string;
  type: string;
  payload: Record<string, unknown>;
}

export interface EventInput {
  type: string;
  payload?: Record<string, unknown>;
  actor?: string;
  ts?: string;
  seq?: number;
}

export interface ModuleManifest {
  id: string;
  kind: string;
  layer: string;
  entry: string;
  params?: Record<string, unknown>;
}

export interface LoadedModule {
  manifest: ModuleManifest;
  dir: string;
  entry: string;
}

export interface CheckpointInfo {
  seq: number;
  label: string;
  dir: string;
}

export interface TaskCheckpoint {
  seq: number;
  step: number;
  label: string;
}

export interface TaskState {
  steps: string[];
  index: number;
  checkpoints: TaskCheckpoint[];
}
