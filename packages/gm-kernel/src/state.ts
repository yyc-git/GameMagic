import * as fs from "node:fs";
import * as path from "node:path";
import { listCheckpoints, restore } from "./checkpoints";
import { Store, TaskState } from "./types";

function taskPath(store: Store): string {
  return path.join(store.root, store.metaDir, "task.json");
}

export function saveTask(store: Store, task: TaskState): TaskState {
  fs.mkdirSync(path.join(store.root, store.metaDir), { recursive: true });
  fs.writeFileSync(taskPath(store), JSON.stringify(task, null, 2), "utf8");
  return task;
}

export function loadTask(store: Store): TaskState | null {
  const file = taskPath(store);
  if (!fs.existsSync(file)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(file, "utf8")) as TaskState;
}

export function startTask(store: Store, steps: string[]): TaskState {
  return saveTask(store, { steps, index: 0, checkpoints: [] });
}

export function advance(store: Store, task: TaskState): TaskState {
  task.index = Math.min(task.index + 1, Math.max(task.steps.length - 1, 0));
  return saveTask(store, task);
}

export function undo(store: Store, task: TaskState): TaskState {
  const cp = task.checkpoints[task.checkpoints.length - 1];
  if (!cp) {
    throw new Error("nothing to undo");
  }
  const target = listCheckpoints(store).find((item) => item.seq === cp.seq);
  restore(store, cp.seq);
  if (target) {
    fs.rmSync(target.dir, { recursive: true, force: true });
  }
  task.checkpoints.pop();
  task.index = cp.step;
  return saveTask(store, task);
}
