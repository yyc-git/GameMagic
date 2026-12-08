import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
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

function makeProject(): Store {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-kernel-checkpoints-"));
  const store: Store = { root, metaDir: ".meta" };
  fs.writeFileSync(path.join(root, "index.html"), "v1", "utf8");
  appendEvent(store, { type: "task.started" });
  return store;
}

describe("checkpoints", () => {
  test("snapshot then restore rolls files back but keeps events", () => {
    const store = makeProject();
    const cp = snapshot(store, "before change");
    expect(cp.seq).toBe(1);

    fs.writeFileSync(path.join(store.root, "index.html"), "v2", "utf8");
    fs.mkdirSync(path.join(store.root, "node_modules"));

    restore(store, cp.seq);

    expect(fs.readFileSync(path.join(store.root, "index.html"), "utf8")).toBe("v1");
    expect(fs.existsSync(path.join(store.root, "node_modules"))).toBe(false);

    const eventFiles = fs.readdirSync(path.join(store.root, ".meta", "events"));
    expect(eventFiles.length).toBeGreaterThan(0);
    fs.rmSync(store.root, { recursive: true, force: true });
  });

  test("restore rejects unknown seq", () => {
    const store = makeProject();
    expect(() => restore(store, 99)).toThrow(/not found/);
    fs.rmSync(store.root, { recursive: true, force: true });
  });

  test("history is capped and the archive has a second-level cap", () => {
    const store = makeProject();
    for (let i = 0; i < MAX_CHECKPOINTS + 20; i += 1) {
      snapshot(store, `h-${i}`);
    }
    expect(listCheckpoints(store)).toHaveLength(MAX_CHECKPOINTS);
    expect(listArchivedCheckpoints(store)).toHaveLength(20);

    for (let i = 0; i < MAX_ARCHIVED_CHECKPOINTS + 20; i += 1) {
      snapshot(store, `a-${i}`);
    }
    expect(listCheckpoints(store).length).toBeLessThanOrEqual(MAX_CHECKPOINTS);
    expect(listArchivedCheckpoints(store).length).toBeLessThanOrEqual(
      MAX_ARCHIVED_CHECKPOINTS
    );
    fs.rmSync(store.root, { recursive: true, force: true });
  });

  test("removeCheckpoint also removes archived entries (no orphans)", () => {
    const store = makeProject();
    for (let i = 0; i < MAX_CHECKPOINTS + 5; i += 1) {
      snapshot(store, `h-${i}`);
    }
    const archived = listArchivedCheckpoints(store);
    expect(archived.length).toBe(5);
    const target = archived[0];
    expect(removeCheckpoint(store, target.seq)).toBe(true);
    expect(fs.existsSync(target.dir)).toBe(false);
    expect(listArchivedCheckpoints(store).some((cp) => cp.seq === target.seq)).toBe(false);
    fs.rmSync(store.root, { recursive: true, force: true });
  });

  test("task.checkpoints follows the same cap when advancing", () => {
    const store = makeProject();
    startTask(store, Array.from({ length: MAX_CHECKPOINTS + 30 }, (_, i) => `step-${i}`));
    for (let i = 0; i < MAX_CHECKPOINTS + 30; i += 1) {
      const task = loadTask(store);
      if (!task) {
        throw new Error("missing task");
      }
      advance(store, task);
    }
    const task = loadTask(store);
    expect(task).not.toBeNull();
    expect(task!.checkpoints.length).toBeLessThanOrEqual(MAX_CHECKPOINTS);
    expect(task!.cursor).toBe(task!.checkpoints.length - 1);
    fs.rmSync(store.root, { recursive: true, force: true });
  });
});
