import * as fs from "node:fs";
import * as path from "node:path";
import { MAX_CHECKPOINTS, removeCheckpoint, restore, snapshot } from "./checkpoints";
import { Store, TaskState } from "./types";

function taskPath(store: Store): string {
  return path.join(store.root, store.metaDir, "task.json");
}

export function normalizeTask(task: TaskState): TaskState {
  if (!Array.isArray(task.checkpoints)) {
    task.checkpoints = [];
  }
  if (typeof task.cursor !== "number" || Number.isNaN(task.cursor)) {
    task.cursor = task.checkpoints.length ? task.checkpoints.length - 1 : -1;
  }
  if (typeof task.index !== "number") {
    task.index = task.checkpoints[task.cursor]?.step ?? 0;
  }
  return task;
}

export function saveTask(store: Store, task: TaskState): TaskState {
  normalizeTask(task);
  fs.mkdirSync(path.join(store.root, store.metaDir), { recursive: true });
  fs.writeFileSync(taskPath(store), JSON.stringify(task, null, 2), "utf8");
  return task;
}

export function loadTask(store: Store): TaskState | null {
  const file = taskPath(store);
  if (!fs.existsSync(file)) {
    return null;
  }
  return normalizeTask(JSON.parse(fs.readFileSync(file, "utf8")) as TaskState);
}

export function startTask(store: Store, steps: string[]): TaskState {
  return saveTask(store, { steps, index: 0, checkpoints: [], cursor: -1 });
}

function truncateRedo(store: Store, task: TaskState): void {
  const keep = task.cursor + 1;
  if (keep < task.checkpoints.length) {
    const removed = task.checkpoints.splice(keep);
    for (const cp of removed) {
      removeCheckpoint(store, cp.seq);
    }
  }
}

function capTaskHistory(store: Store, task: TaskState): void {
  if (task.checkpoints.length <= MAX_CHECKPOINTS) {
    return;
  }
  const drop = task.checkpoints.length - MAX_CHECKPOINTS;
  const removed = task.checkpoints.splice(0, drop);
  for (const cp of removed) {
    removeCheckpoint(store, cp.seq);
  }
  task.cursor = Math.max(0, task.cursor - drop);
}

export function advance(store: Store, task: TaskState): TaskState {
  normalizeTask(task);
  const nextIndex = Math.min(task.index + 1, Math.max(task.steps.length - 1, 0));
  truncateRedo(store, task);
  const label = task.steps[nextIndex] ?? `step-${nextIndex}`;
  const cp = snapshot(store, label);
  task.checkpoints.push({ seq: cp.seq, step: nextIndex, label: cp.label });
  task.cursor = task.checkpoints.length - 1;
  task.index = nextIndex;
  // task.json must not accumulate checkpoints forever either (audit #11).
  capTaskHistory(store, task);
  return saveTask(store, task);
}

export function undo(store: Store, task: TaskState): TaskState {
  normalizeTask(task);
  if (task.cursor <= 0) {
    throw new Error("nothing to undo");
  }
  task.cursor -= 1;
  const cp = task.checkpoints[task.cursor];
  restore(store, cp.seq);
  task.index = cp.step;
  return saveTask(store, task);
}

export function redo(store: Store, task: TaskState): TaskState {
  normalizeTask(task);
  if (task.cursor >= task.checkpoints.length - 1) {
    throw new Error("nothing to redo");
  }
  task.cursor += 1;
  const cp = task.checkpoints[task.cursor];
  restore(store, cp.seq);
  task.index = cp.step;
  return saveTask(store, task);
}
