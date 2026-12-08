import * as fs from "node:fs";
import * as path from "node:path";
import { CheckpointInfo, Store } from "./types";

export const MAX_CHECKPOINTS = 50;

function checkpointRoot(store: Store): string {
  return path.join(store.root, store.metaDir, "checkpoints");
}

function archiveRoot(store: Store): string {
  return path.join(store.root, store.metaDir, "checkpoints-archive");
}

function excludedPrefixes(store: Store): string[] {
  return [
    path.join(store.metaDir, "events"),
    path.join(store.metaDir, "checkpoints"),
    path.join(store.metaDir, "checkpoints-archive"),
    path.join(store.metaDir, "work")
  ];
}

function isExcluded(store: Store, rel: string): boolean {
  // V0.2: only node_modules is skipped. A runnable server artifact under a
  // `dist/` folder must survive undo/redo, so it is snapshotted too.
  if (rel.split(path.sep).some((part) => part === "node_modules")) {
    return true;
  }
  for (const prefix of excludedPrefixes(store)) {
    if (rel === prefix || rel.startsWith(prefix + path.sep)) {
      return true;
    }
  }
  return false;
}

function copyTree(store: Store, src: string, dst: string, rel: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const childRel = rel ? path.join(rel, ent.name) : ent.name;
    if (isExcluded(store, childRel)) {
      continue;
    }
    const from = path.join(src, ent.name);
    const to = path.join(dst, ent.name);
    if (ent.isDirectory()) {
      copyTree(store, from, to, childRel);
    } else if (ent.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}

function cleanRoot(store: Store): void {
  for (const ent of fs.readdirSync(store.root, { withFileTypes: true })) {
    if (ent.name === store.metaDir) {
      continue;
    }
    fs.rmSync(path.join(store.root, ent.name), { recursive: true, force: true });
  }
}

function readCheckpointDir(dir: string): CheckpointInfo[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const out: CheckpointInfo[] = [];
  for (const name of fs.readdirSync(dir)) {
    const m = /^(\d+)-(.+)$/.exec(name);
    if (!m) {
      continue;
    }
    out.push({ seq: Number(m[1]), label: m[2], dir: path.join(dir, name) });
  }
  out.sort((a, b) => a.seq - b.seq);
  return out;
}

export function listCheckpoints(store: Store): CheckpointInfo[] {
  return readCheckpointDir(checkpointRoot(store));
}

export function listArchivedCheckpoints(store: Store): CheckpointInfo[] {
  return readCheckpointDir(archiveRoot(store));
}

function findCheckpoint(store: Store, seq: number): CheckpointInfo | null {
  return (
    listCheckpoints(store).find((item) => item.seq === seq) ??
    listArchivedCheckpoints(store).find((item) => item.seq === seq) ??
    null
  );
}

function capHistory(store: Store): void {
  const all = listCheckpoints(store);
  if (all.length <= MAX_CHECKPOINTS) {
    return;
  }
  const oldest = all.slice(0, all.length - MAX_CHECKPOINTS);
  const target = archiveRoot(store);
  fs.mkdirSync(target, { recursive: true });
  for (const cp of oldest) {
    const dest = path.join(target, path.basename(cp.dir));
    fs.renameSync(cp.dir, dest);
  }
}

export function snapshot(store: Store, label: string): CheckpointInfo {
  const safeLabel = label.replace(/[^a-zA-Z0-9._-]+/g, "-") || "checkpoint";
  const existing = listCheckpoints(store);
  const archived = listArchivedCheckpoints(store);
  const maxSeq = [...existing, ...archived].reduce((max, item) => Math.max(max, item.seq), 0);
  const seq = maxSeq + 1;
  const dir = path.join(checkpointRoot(store), `${seq}-${safeLabel}`);
  fs.mkdirSync(dir, { recursive: true });
  copyTree(store, store.root, dir, "");
  capHistory(store);
  return { seq, label: safeLabel, dir };
}

export function restore(store: Store, seq: number): CheckpointInfo {
  const found = findCheckpoint(store, seq);
  if (!found) {
    throw new Error(`checkpoint not found: ${seq}`);
  }
  cleanRoot(store);
  copyTree(store, found.dir, store.root, "");
  return found;
}

export function removeCheckpoint(store: Store, seq: number): boolean {
  const found = listCheckpoints(store).find((item) => item.seq === seq);
  if (!found) {
    return false;
  }
  fs.rmSync(found.dir, { recursive: true, force: true });
  return true;
}
