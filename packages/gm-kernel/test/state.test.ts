import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { appendEvent, listCheckpoints, loadTask, saveTask, snapshot, startTask, undo } from "../src";
import { Store } from "../src/types";

function makeProject(): Store {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-kernel-state-"));
  const store: Store = { root, metaDir: ".meta" };
  appendEvent(store, { type: "task.started" });
  return store;
}

describe("state", () => {
  test("undo aligns index with the restored checkpoint step and removes its directory", () => {
    const store = makeProject();
    const task = startTask(store, ["first", "second", "third"]);
    fs.writeFileSync(path.join(store.root, "index.html"), "v1", "utf8");

    const cp = snapshot(store, "second");
    task.checkpoints.push({ seq: cp.seq, step: 1, label: cp.label });
    task.index = 2;
    saveTask(store, task);

    fs.writeFileSync(path.join(store.root, "index.html"), "v2", "utf8");

    const next = undo(store, task);

    expect(next.index).toBe(1);
    expect(fs.readFileSync(path.join(store.root, "index.html"), "utf8")).toBe("v1");
    expect(listCheckpoints(store)).toHaveLength(0);
    expect(fs.existsSync(cp.dir)).toBe(false);
    expect(loadTask(store)?.index).toBe(1);

    fs.rmSync(store.root, { recursive: true, force: true });
  });
});
