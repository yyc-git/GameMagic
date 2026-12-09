import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { appendEvent, readEvents } from "../src";
import { Store } from "../src/types";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "events.feature"));

let store: Store;
let first: ReturnType<typeof appendEvent> | null = null;
let second: ReturnType<typeof appendEvent> | null = null;
let all: ReturnType<typeof readEvents> = [];

afterEach(() => {
  if (store) {
    fs.rmSync(store.root, { recursive: true, force: true });
  }
});

defineFeature(feature, (test) => {
  test("追加事件分配递增序号并写每日 jsonl", ({ given, when, then, and }) => {
    given(/^一个新的空存储$/, () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-kernel-events-"));
      store = { root, metaDir: ".meta" };
    });

    when(/^追加事件 step\.done$/, () => {
      first = appendEvent(store, { type: "step.done" });
    });

    and(/^追加事件 task\.done 带 actor 与 payload$/, () => {
      second = appendEvent(store, { type: "task.done", actor: "tester", payload: { x: 1 } });
    });

    then(/^第一个事件序号应为 (\d+) 且第二个为 (\d+)$/, (a: string, b: string) => {
      expect(first?.seq).toBe(Number(a));
      expect(second?.seq).toBe(Number(b));
    });

    and(/^第二个事件版本为 (\d+)、actor 为 tester、payload 为 \{x:1\}$/, (version: string) => {
      expect(second?.v).toBe(Number(version));
      expect(second?.actor).toBe("tester");
      expect(second?.payload).toEqual({ x: 1 });
    });

    and(/^事件目录应只有一个每日 jsonl 文件$/, () => {
      const files = fs.readdirSync(path.join(store.root, ".meta", "events"));
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(/^\d{4}-\d{2}-\d{2}\.jsonl$/);
    });

    and(/^读取事件应按顺序返回 step\.done、task\.done$/, () => {
      all = readEvents(store);
      expect(all.map((e) => e.type)).toEqual(["step.done", "task.done"]);
    });
  });

  test("新存储读取事件返回空数组", ({ given, when, then }) => {
    given(/^一个新的空存储$/, () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-kernel-events-"));
      store = { root, metaDir: ".meta" };
    });

    when(/^读取全部事件$/, () => {
      all = readEvents(store);
    });

    then(/^应返回空数组$/, () => {
      expect(all).toEqual([]);
    });
  });
});
