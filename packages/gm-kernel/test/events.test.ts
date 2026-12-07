import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { appendEvent, readEvents } from "../src";
import { Store } from "../src/types";

function makeStore(): Store {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-kernel-events-"));
  return { root, metaDir: ".meta" };
}

describe("events", () => {
  test("append assigns increasing seq and writes daily jsonl", () => {
    const store = makeStore();
    const a = appendEvent(store, { type: "step.done" });
    const b = appendEvent(store, { type: "task.done", actor: "tester", payload: { x: 1 } });
    expect(a.seq).toBe(1);
    expect(b.seq).toBe(2);
    expect(b.v).toBe(1);
    expect(b.actor).toBe("tester");
    expect(b.payload).toEqual({ x: 1 });

    const files = fs.readdirSync(path.join(store.root, ".meta", "events"));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^\d{4}-\d{2}-\d{2}\.jsonl$/);

    const all = readEvents(store);
    expect(all.map((e) => e.type)).toEqual(["step.done", "task.done"]);
    fs.rmSync(store.root, { recursive: true, force: true });
  });

  test("readEvents returns empty array for a fresh store", () => {
    const store = makeStore();
    expect(readEvents(store)).toEqual([]);
    fs.rmSync(store.root, { recursive: true, force: true });
  });
});
