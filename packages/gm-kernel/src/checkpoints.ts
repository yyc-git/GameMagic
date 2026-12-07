import * as fs from "node:fs";
import * as path from "node:path";
import { CheckpointInfo, Store } from "./types";

function checkpointRoot(store: Store): string {
  return path.join(store.root, store.metaDir, "checkpoints");
}

function excludedPrefixes(store: Store): string[] {
  return [
    path.join(store.metaDir, "events"),
    path.join(store.metaDir, "checkpoints")
  ];
}

function isExcluded(store: Store, rel: string): boolean {
  if (rel.split(path.sep).some((part) => part === "node_modules" || part === "dist")) {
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

export function listCheckpoints(store: Store): CheckpointInfo[] {
  const dir = checkpointRoot(store);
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

export function snapshot(store: Store, label: string): CheckpointInfo {
  const safeLabel = label.replace(/[^a-zA-Z0-9._-]+/g, "-") || "checkpoint";
  const existing = listCheckpoints(store);
  const seq = existing.length ? existing[existing.length - 1].seq + 1 : 1;
  const dir = path.join(checkpointRoot(store), `${seq}-${safeLabel}`);
  fs.mkdirSync(dir, { recursive: true });
  copyTree(store, store.root, dir, "");
  return { seq, label: safeLabel, dir };
}

export function restore(store: Store, seq: number): CheckpointInfo {
  const found = listCheckpoints(store).find((item) => item.seq === seq);
  if (!found) {
    throw new Error(`checkpoint not found: ${seq}`);
  }
  cleanRoot(store);
  copyTree(store, found.dir, store.root, "");
  return found;
}
