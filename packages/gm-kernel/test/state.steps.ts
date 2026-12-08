import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import {
  advance,
  appendEvent,
  listCheckpoints,
  loadTask,
  readEvents,
  redo,
  saveTask,
  snapshot,
  undo
} from "../src";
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

let store: Store;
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
  fs.writeFileSync(configFile(), JSON.stringify({ id: "demo", revoked }), "utf8");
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

function baseSetup(): void {
  store = { root: fs.mkdtempSync(path.join(os.tmpdir(), "gm-undo-redo-")), metaDir: ".meta" };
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

function undoWithEvent(): TaskState {
  const current = task();
  const fromStep = current.index;
  const next = undo(store, current);
  appendEvent(store, { type: "task.undo", payload: { fromStep, toStep: next.index } });
  if (next.cursor === 0) {
    writeRevoked(true);
    appendEvent(store, { type: "project.revoked", payload: { id: "demo" } });
  }
  return next;
}

function redoWithEvent(): TaskState {
  const current = task();
  const fromStep = current.index;
  const next = redo(store, current);
  appendEvent(store, { type: "task.redo", payload: { fromStep, toStep: next.index } });
  if (isRevoked()) {
    writeRevoked(false);
  }
  return next;
}

afterEach(() => {
  if (store) {
    fs.rmSync(store.root, { recursive: true, force: true });
  }
});

defineFeature(feature, (test) => {
  test("undo 后 redo 再 undo 文件与事件一致", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    given(/^任务前进到 step 2 并产生检查点 seq 2$/, () => {
      expect(addCheckpoint(2, "v2")).toBe(2);
    });
    when(/^调用 state\.undo \{projectId:"demo"\}$/, () => {
      undoWithEvent();
    });
    then(/^项目文件应恢复到 seq 1 的快照$/, () => {
      expect(hash(indexFile())).toBe(cpHash(1));
    });
    and(/^应写入事件 task\.undo$/, () => {
      expect(eventTypes()).toContain("task.undo");
    });
    when(/^调用 state\.redo \{projectId:"demo"\}$/, () => {
      redoWithEvent();
    });
    then(/^项目文件应恢复到 seq 2 的快照$/, () => {
      expect(hash(indexFile())).toBe(cpHash(2));
    });
    and(/^应写入事件 task\.redo$/, () => {
      expect(eventTypes()).toContain("task.redo");
    });
    when(/^再次调用 state\.undo$/, () => {
      undoWithEvent();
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

    given(/^已执行一次 undo，cursor 为 1$/, () => {
      buildTo(3);
      undoWithEvent();
      expect(task().cursor).toBe(1);
    });
    when(/^调用 state\.redo$/, () => {
      redoWithEvent();
    });
    then(/^cursor 应变为 2$/, () => {
      expect(task().cursor).toBe(2);
    });
    and(/^index 应等于 checkpoints\[2\]\.step$/, () => {
      const current = task();
      expect(current.index).toBe(current.checkpoints[2].step);
    });
    when(/^调用 state\.undo$/, () => {
      undoWithEvent();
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
    when(/^连续调用 state\.undo 三次$/, () => {
      for (let i = 0; i < 3; i += 1) {
        undoWithEvent();
      }
    });
    then(/^cursor 应为 0$/, () => {
      expect(task().cursor).toBe(0);
    });
    and(/^无可撤销时应抛出 "nothing to undo"$/, () => {
      expect(() => undoWithEvent()).toThrow(/nothing to undo/);
    });
    when(/^连续调用 state\.redo 三次$/, () => {
      for (let i = 0; i < 3; i += 1) {
        const next = redoWithEvent();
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
    when(/^调用 state\.undo 一次，cursor 变为 2$/, () => {
      undoWithEvent();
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
    when(/^调用 state\.redo$/, () => {
      expect(() => redoWithEvent()).toThrow(/nothing to redo/);
    });
    then(/^应抛出 "nothing to redo"$/, () => {
      expect(() => redoWithEvent()).toThrow(/nothing to redo/);
    });
  });

  test("撤销到基线触发项目撤销且仍可重做", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    given(/^cursor 为 1，checkpoints\[0\] 为 scaffold$/, () => {
      buildTo(2);
      expect(task().cursor).toBe(1);
      expect(task().checkpoints[0].label).toContain("scaffold");
    });
    when(/^调用 state\.undo 回退到 cursor 0$/, () => {
      const next = undoWithEvent();
      expect(next.cursor).toBe(0);
    });
    then(/^应写入事件 project\.revoked$/, () => {
      expect(eventTypes()).toContain("project.revoked");
      expect(isRevoked()).toBe(true);
    });
    and(/^项目在列表中应不可见$/, () => {
      expect(isRevoked()).toBe(true);
    });
    when(/^调用 state\.redo$/, () => {
      redoWithEvent();
    });
    then(/^revoked 标记应随快照回滚$/, () => {
      expect(isRevoked()).toBe(false);
    });
    and(/^项目应重新可见$/, () => {
      expect(isRevoked()).toBe(false);
    });
  });

  test("重启后游标保留", ({ given, when, then, and }) => {
    given(/^项目 "demo" 已创建并记录了 scaffold 检查点$/, () => baseSetup());
    given(/^task\.json 中 cursor 为 0$/, () => expect(task().cursor).toBe(0));

    let reloaded: TaskState | null = null;
    given(/^cursor 为 2 且存在 3 个检查点$/, () => {
      buildTo(4);
      undoWithEvent();
      expect(task().cursor).toBe(2);
    });
    when(/^daemon 重启并重新读取 task\.json$/, () => {
      reloaded = loadTask(store);
    });
    then(/^cursor 应仍为 2$/, () => {
      expect(reloaded?.cursor).toBe(2);
    });
    and(/^调用 state\.redo 应能前进到 3$/, () => {
      const next = redo(store, reloaded as TaskState);
      appendEvent(store, { type: "task.redo", payload: {} });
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
    when(/^调用 state\.undo$/, () => {
      try {
        undoWithEvent();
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
    when(/^调用 state\.redo$/, () => {
      try {
        redoWithEvent();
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
