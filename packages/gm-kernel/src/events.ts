import * as fs from "node:fs";
import * as path from "node:path";
import { EventInput, KernelEvent, Store } from "./types";

function metaPath(store: Store, ...parts: string[]): string {
  return path.join(store.root, store.metaDir, ...parts);
}

export function readEvents(store: Store): KernelEvent[] {
  const dir = metaPath(store, "events");
  if (!fs.existsSync(dir)) {
    return [];
  }
  const out: KernelEvent[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".jsonl")) {
      continue;
    }
    const text = fs.readFileSync(path.join(dir, name), "utf8");
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) {
        continue;
      }
      try {
        out.push(JSON.parse(line) as KernelEvent);
      } catch {
        continue;
      }
    }
  }
  out.sort((a, b) => a.seq - b.seq || a.ts.localeCompare(b.ts));
  return out;
}

export function appendEvent(store: Store, input: EventInput): KernelEvent {
  const existing = readEvents(store);
  const lastSeq = existing.length ? existing[existing.length - 1].seq : 0;
  const seq = input.seq ?? lastSeq + 1;
  const ts = input.ts ?? new Date().toISOString();
  const evt: KernelEvent = {
    seq,
    v: 1,
    ts,
    actor: input.actor ?? "system",
    type: input.type,
    payload: input.payload ?? {}
  };
  const day = new Date(ts).toISOString().slice(0, 10);
  const dir = metaPath(store, "events");
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${day}.jsonl`), JSON.stringify(evt) + "\n", "utf8");
  return evt;
}
