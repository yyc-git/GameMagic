import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import {
  MAX_ARCHIVED_CHECKPOINTS,
  MAX_CHECKPOINTS,
  advance,
  appendEvent,
  listArchivedCheckpoints,
  listCheckpoints,
  loadTask,
  removeCheckpoint,
  restore,
  snapshot,
  startTask
} from "../src";
import { Store } from "../src/types";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "checkpoint.feature"));

let store: Store;

function makeProject(): Store {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-kernel-checkpoints-"));
  const created: Store = { root, metaDir: ".meta" };
  fs.writeFileSync(path.join(root, "index.html"), "v1", "utf8");
  appendEvent(created, { type: "task.started" });
  return created;
}

afterEach(() => {
  if (store) {
    fs.rmSync(store.root, { recursive: true, force: true });
  }
});

defineFeature(feature, (test) => {
  test("快照后恢复回滚文件但保留事件", ({ given, when, then, and }) => {
    let cp: { seq: number } | null = null;

    given(/^一个带事件的项目存储$/, () => {
      store = makeProject();
    });

    when(/^创建快照 "([^"]+)"$/, (label: string) => {
      cp = snapshot(store, label);
    });

    then(/^快照序号应为 (\d+)$/, (seq: string) => {
      expect(cp?.seq).toBe(Number(seq));
    });

    when(/^修改 index\.html 为 v2 并新建 node_modules$/, () => {
      fs.writeFileSync(path.join(store.root, "index.html"), "v2", "utf8");
      fs.mkdirSync(path.join(store.root, "node_modules"));
    });

    and(/^恢复到该快照$/, () => {
      restore(store, cp!.seq);
    });

    then(/^index\.html 应回滚为 v1$/, () => {
      expect(fs.readFileSync(path.join(store.root, "index.html"), "utf8")).toBe("v1");
    });

    and(/^node_modules 应被删除$/, () => {
      expect(fs.existsSync(path.join(store.root, "node_modules"))).toBe(false);
    });

    and(/^事件目录应仍有记录$/, () => {
      const eventFiles = fs.readdirSync(path.join(store.root, ".meta", "events"));
      expect(eventFiles.length).toBeGreaterThan(0);
    });
  });

  test("恢复拒绝未知序号", ({ given, when, then }) => {
    let caught: Error | null = null;

    given(/^一个带事件的项目存储$/, () => {
      store = makeProject();
    });

    when(/^恢复到序号 (\d+)$/, (seq: string) => {
      try {
        restore(store, Number(seq));
      } catch (err) {
        caught = err as Error;
      }
    });

    then(/^应报 not found$/, () => {
      expect(caught?.message).toMatch(/not found/);
    });
  });

  test("历史有上限且归档有二级上限", ({ given, when, then, and }) => {
    given(/^一个带事件的项目存储$/, () => {
      store = makeProject();
    });

    when(/^连续创建超过上限的快照$/, () => {
      for (let i = 0; i < MAX_CHECKPOINTS + 20; i += 1) {
        snapshot(store, `h-${i}`);
      }
    });

    then(/^活动快照数应等于上限$/, () => {
      expect(listCheckpoints(store)).toHaveLength(MAX_CHECKPOINTS);
    });

    and(/^归档快照数应为 (\d+)$/, (count: string) => {
      expect(listArchivedCheckpoints(store)).toHaveLength(Number(count));
    });

    when(/^再连续创建超过归档上限的快照$/, () => {
      for (let i = 0; i < MAX_ARCHIVED_CHECKPOINTS + 20; i += 1) {
        snapshot(store, `a-${i}`);
      }
    });

    then(/^活动快照数不应超过上限$/, () => {
      expect(listCheckpoints(store).length).toBeLessThanOrEqual(MAX_CHECKPOINTS);
    });

    and(/^归档快照数不应超过归档上限$/, () => {
      expect(listArchivedCheckpoints(store).length).toBeLessThanOrEqual(MAX_ARCHIVED_CHECKPOINTS);
    });
  });

  test("删除检查点同时删除归档条目", ({ given, when, then, and }) => {
    let archived: Array<{ seq: number; dir: string }> = [];
    let target: { seq: number; dir: string } | null = null;
    let removed = false;

    given(/^一个带事件的项目存储$/, () => {
      store = makeProject();
    });

    when(/^连续创建超过上限 (\d+) 个快照$/, (extra: string) => {
      for (let i = 0; i < MAX_CHECKPOINTS + Number(extra); i += 1) {
        snapshot(store, `h-${i}`);
      }
      archived = listArchivedCheckpoints(store);
    });

    then(/^归档应有 (\d+) 个$/, (count: string) => {
      expect(archived.length).toBe(Number(count));
    });

    when(/^删除最早归档的检查点$/, () => {
      target = archived[0];
      removed = removeCheckpoint(store, target.seq);
    });

    then(/^删除应返回 true 且目录不存在$/, () => {
      expect(removed).toBe(true);
      expect(fs.existsSync(target!.dir)).toBe(false);
    });

    and(/^归档中不应再有该序号$/, () => {
      expect(listArchivedCheckpoints(store).some((cp) => cp.seq === target!.seq)).toBe(false);
    });
  });

  test("推进时 task.checkpoints 遵守同一上限", ({ given, when, then, and }) => {
    given(/^一个带事件的项目存储$/, () => {
      store = makeProject();
    });

    when(/^启动包含超过上限步骤的任务并推进到末尾$/, () => {
      startTask(store, Array.from({ length: MAX_CHECKPOINTS + 30 }, (_, i) => `step-${i}`));
      for (let i = 0; i < MAX_CHECKPOINTS + 30; i += 1) {
        const task = loadTask(store);
        if (!task) {
          throw new Error("missing task");
        }
        advance(store, task);
      }
    });

    then(/^task 检查点数不应超过上限$/, () => {
      const task = loadTask(store);
      expect(task).not.toBeNull();
      expect(task!.checkpoints.length).toBeLessThanOrEqual(MAX_CHECKPOINTS);
    });

    and(/^cursor 应等于检查点数减一$/, () => {
      const task = loadTask(store);
      expect(task!.cursor).toBe(task!.checkpoints.length - 1);
    });
  });
});
