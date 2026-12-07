import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { appendEvent, restore, snapshot } from "../src";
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
});
