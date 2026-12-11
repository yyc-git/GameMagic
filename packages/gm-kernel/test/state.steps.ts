import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import {
  advance,
  listCheckpoints,
  loadTask,
  readEvents,
  saveTask,
  snapshot
} from "../src";
import { dispatch } from "../../gm-daemon/src/rpc";
import { listProjects } from "../../gm-daemon/src/core";
import type { Store, TaskState } from "../src/types";

const feature = loadFeature(
  path.join(
    __dirname,
    "..",
    "..",
    "..",
    "笔记",
    "项目文档",
    "changes",
    "2026-12-08-v02-arch",
    "specs",
    "undo-redo.feature"
  )
);

const PROJECT_ID = "demo";
let store: Store;
let parentRoot = "";
let contents: Record<number, string> = {};

function indexFile(): string {
  return path.join(store.root, "index.html");
}
function configFile(): string {
  return path.join(store.root, store.metaDir, "config.json");
}
function writeVersion(value: string): void {
  fs.writeFileSync(indexFile(), value, "utf8");
}
function writeRevoked(revoked: boolean): void {
  fs.mkdirSync(path.join(store.root, store.metaDir), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify({ id: PROJECT_ID, revoked }), "utf8");
}
function isRevoked(): boolean {
  try {
    return JSON.parse(fs.readFileSync(configFile(), "utf8")).revoked === true;
  } catch {
    return false;
  }
}
function hash(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function cpDir(seq: number): string {
  const found = listCheckpoints(store).find((item) => item.seq === seq);
  if (!found) {
    throw new Error(`missing checkpoint ${seq}`);
  }
  return found.dir;
}
function cpHash(seq: number): string {
  return hash(path.join(cpDir(seq), "index.html"));
}
function task(): TaskState {
  const value = loadTask(store);
  if (!value) {
    throw new Error("missing task");
  }
  return value;
}
function eventTypes(): string[] {
  return readEvents(store).map((event) => event.type);
}

// These go through the REAL production handlers (dispatch → stateUndo /
// stateRedo in packages/gm-daemon/src/rpc.ts), not a test-local copy. Deleting
// the revoke logic there now turns these scenarios red (audit #0-12).
async function stateUndo(): Promise<TaskState> {
  const result = await dispatch(RPC.state.undo, { projectId: PROJECT_ID });
  return (result as { task: TaskState }).task;
}

async function stateRedo(): Promise<TaskState> {
  const result = await dispatch(RPC.state.redo, { projectId: PROJECT_ID });
  return (result as { task: TaskState }).task;
}

function baseSetup(): void {
  parentRoot = fs.mkdtempSync(path.join(os.tmpdir(), "gm-undo-redo-"));
  const projectsRoot = path.join(parentRoot, "projects");
  process.env.GM_PROJECTS_DIR = projectsRoot;
  store = { root: path.join(projectsRoot, PROJECT_ID), metaDir: ".gamemagic" };
  fs.mkdirSync(store.root, { recursive: true });
  contents = {};
  writeVersion("v1");
  writeRevoked(false);
  const cp = snapshot(store, "scaffold");
  contents[cp.seq] = "v1";
  const initial: TaskState = {
    steps: ["s0", "s1", "s2", "s3", "s4"],
    index: 0,
    checkpoints: [{ seq: cp.seq, step: 0, label: cp.label }],
    cursor: 0
  };
  saveTask(store, initial);
}

function addCheckpoint(step: number, content: string): number {
  writeVersion(content);
  writeRevoked(false);
  const cp = snapshot(store, `step-${step}`);
  contents[cp.seq] = content;
  const current = task();
  current.checkpoints.push({ seq: cp.seq, step, label: cp.label });
  current.cursor = current.checkpoints.length - 1;
  current.index = step;
  saveTask(store, current);
  return cp.seq;
}

function buildTo(count: number): void {
  while (task().checkpoints.length < count) {
    const index = task().checkpoints.length;
    addCheckpoint(index, `v${index + 1}`);
  }
}

afterEach(() => {
  delete process.env.GM_PROJECTS_DIR;
  if (parentRoot) {
    fs.rmSync(parentRoot, { recursive: true, force: true });
    parentRoot = "";
  }
});

defineFeature(feature, (test) => {
  test("undo 后 redo 再 undo 文件与事件一致", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    given(/^任务前进到 step 2 并产生检查点 seq 2$/, () => {
      expect(addCheckpoint(2, "v2")).toBe(2);
    });
    when(/^调用 state\.undo \{projectId:"demo"\}$/, async () => {
      await stateUndo();
    });
    then(/^项目文件应恢复到 seq 1 的快照$/, () => {
      expect(hash(indexFile())).toBe(cpHash(1));
    });
    and(/^应写入事件 task\.undo$/, () => {
      expect(eventTypes()).toContain("task.undo");
    });
    when(/^调用 state\.redo \{projectId:"demo"\}$/, async () => {
      await stateRedo();
    });
    then(/^项目文件应恢复到 seq 2 的快照$/, () => {
      expect(hash(indexFile())).toBe(cpHash(2));
    });
    and(/^应写入事件 task\.redo$/, () => {
      expect(eventTypes()).toContain("task.redo");
    });
    when(/^再次调用 state\.undo$/, async () => {
      await stateUndo();
    });
    then(/^项目文件应再次恢复到 seq 1 的快照$/, () => {
      expect(hash(indexFile())).toBe(cpHash(1));
    });
    and(/^三次文件哈希应与各自的快照一致$/, () => {
      expect(hash(indexFile())).toBe(cpHash(1));
      expect(contents[1]).toBe("v1");
    });
  });

  test("redo 后 undo", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    given(/^已执行一次 undo，cursor 为 1$/, async () => {
      buildTo(3);
      await stateUndo();
      expect(task().cursor).toBe(1);
    });
    when(/^调用 state\.redo$/, async () => {
      await stateRedo();
    });
    then(/^cursor 应变为 2$/, () => {
      expect(task().cursor).toBe(2);
    });
    and(/^index 应等于 checkpoints\[2\]\.step$/, () => {
      const current = task();
      expect(current.index).toBe(current.checkpoints[2].step);
    });
    when(/^调用 state\.undo$/, async () => {
      await stateUndo();
    });
    then(/^cursor 应回到 1$/, () => {
      expect(task().cursor).toBe(1);
    });
    and(/^index 应等于 checkpoints\[1\]\.step$/, () => {
      const current = task();
      expect(current.index).toBe(current.checkpoints[1].step);
    });
  });

  test("连续多次撤销与重做", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    given(/^任务已产生 4 个检查点，cursor 为 3$/, () => {
      buildTo(4);
      expect(task().cursor).toBe(3);
    });
    when(/^连续调用 state\.undo 三次$/, async () => {
      for (let i = 0; i < 3; i += 1) {
        await stateUndo();
      }
    });
    then(/^cursor 应为 0$/, () => {
      expect(task().cursor).toBe(0);
    });
    and(/^无可撤销时应抛出 "nothing to undo"$/, async () => {
      await expect(stateUndo()).rejects.toThrow(/nothing to undo/);
    });
    when(/^连续调用 state\.redo 三次$/, async () => {
      for (let i = 0; i < 3; i += 1) {
        const next = await stateRedo();
        expect(hash(indexFile())).toBe(cpHash(next.checkpoints[next.cursor].seq));
      }
    });
    then(/^cursor 应回到 3$/, () => {
      expect(task().cursor).toBe(3);
    });
    and(/^每次恢复的文件哈希应与对应快照一致$/, () => {
      const current = task();
      expect(hash(indexFile())).toBe(cpHash(current.checkpoints[current.cursor].seq));
    });
  });

  test("撤销后新操作截断重做栈", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    given(/^已产生 4 个检查点，cursor 为 3$/, () => {
      buildTo(4);
      expect(task().cursor).toBe(3);
    });
    when(/^调用 state\.undo 一次，cursor 变为 2$/, async () => {
      await stateUndo();
      expect(task().cursor).toBe(2);
    });
    and(/^执行一次新操作并创建新检查点$/, () => {
      writeVersion("vNew");
      writeRevoked(false);
      advance(store, task());
    });
    then(/^checkpoints 长度应被截断为 3$/, () => {
      // Q7: keep slice(0, cursor+1)=3 history entries, then push the new checkpoint => 4 total.
      const current = task();
      expect(current.checkpoints.length - 1).toBe(3);
      expect(current.checkpoints.length).toBe(4);
    });
    and(/^cursor 应指向新检查点$/, () => {
      const current = task();
      expect(current.cursor).toBe(current.checkpoints.length - 1);
      expect(fs.readFileSync(indexFile(), "utf8")).toBe("vNew");
    });
    when(/^调用 state\.redo$/, async () => {
      await expect(stateRedo()).rejects.toThrow(/nothing to redo/);
    });
    then(/^应抛出 "nothing to redo"$/, async () => {
      await expect(stateRedo()).rejects.toThrow(/nothing to redo/);
    });
  });

  test("撤销到基线不弃项目", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    given(/^cursor 为 1，checkpoints\[0\] 为 scaffold$/, () => {
      buildTo(2);
      expect(task().cursor).toBe(1);
      expect(task().checkpoints[0].label).toContain("scaffold");
    });
    let baselineError: unknown = null;
    when(/^调用 state\.undo 回退到 cursor 0$/, async () => {
      const next = await stateUndo();
      expect(next.cursor).toBe(0);
    });
    then(/^应写入事件 task\.undo$/, () => {
      expect(eventTypes()).toContain("task.undo");
    });
    and(/^不应写入事件 project\.revoked$/, () => {
      expect(eventTypes()).not.toContain("project.revoked");
      expect(isRevoked()).toBe(false);
    });
    and(/^项目在列表中应可见$/, () => {
      expect(isRevoked()).toBe(false);
      expect(listProjects().some((item) => item.id === PROJECT_ID)).toBe(true);
    });
    when(/^再次调用 state\.undo$/, async () => {
      try {
        await stateUndo();
      } catch (err) {
        baselineError = err;
      }
    });
    then(/^应抛出 "nothing to undo"$/, () => {
      expect((baselineError as Error)?.message).toMatch(/nothing to undo/);
    });
    and(/^项目应仍在项目列表中$/, () => {
      expect(isRevoked()).toBe(false);
      expect(listProjects().some((item) => item.id === PROJECT_ID)).toBe(true);
    });
    when(/^调用 state\.redo$/, async () => {
      await stateRedo();
    });
    then(/^项目文件应恢复到 seq 2 的快照$/, () => {
      expect(hash(indexFile())).toBe(cpHash(2));
    });
  });

  test("重启后游标保留", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    let reloaded: TaskState | null = null;
    given(/^cursor 为 2 且存在 3 个检查点$/, async () => {
      buildTo(4);
      await stateUndo();
      expect(task().cursor).toBe(2);
    });
    when(/^daemon 重启并重新读取 task\.json$/, () => {
      reloaded = loadTask(store);
    });
    then(/^cursor 应仍为 2$/, () => {
      expect(reloaded?.cursor).toBe(2);
    });
    and(/^调用 state\.redo 应能前进到 3$/, async () => {
      const next = await stateRedo();
      expect(next.cursor).toBe(3);
      expect(next.index).toBe(next.checkpoints[3].step);
    });
  });

  test("没有可撤销内容时报错", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    let initialHash = "";
    let lastError: unknown = null;
    given(/^cursor 为 0$/, () => {
      expect(task().cursor).toBe(0);
      initialHash = hash(indexFile());
    });
    when(/^调用 state\.undo$/, async () => {
      try {
        await stateUndo();
      } catch (err) {
        lastError = err;
      }
    });
    then(/^应抛出 "nothing to undo"$/, () => {
      expect((lastError as Error)?.message).toMatch(/nothing to undo/);
    });
    and(/^项目文件不应发生变化$/, () => {
      expect(hash(indexFile())).toBe(initialHash);
    });
  });

  test("没有可重做内容时报错", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    let initialHash = "";
    let lastError: unknown = null;
    given(/^cursor 等于 checkpoints 长度减一$/, () => {
      buildTo(3);
      const current = task();
      expect(current.cursor).toBe(current.checkpoints.length - 1);
      initialHash = hash(indexFile());
    });
    when(/^调用 state\.redo$/, async () => {
      try {
        await stateRedo();
      } catch (err) {
        lastError = err;
      }
    });
    then(/^应抛出 "nothing to redo"$/, () => {
      expect((lastError as Error)?.message).toMatch(/nothing to redo/);
    });
    and(/^项目文件不应发生变化$/, () => {
      expect(hash(indexFile())).toBe(initialHash);
    });
  });
});
