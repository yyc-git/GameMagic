import { createHash, randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type {
  DiffFile,
  WorkApplyParams,
  WorkApplyResult,
  WorkCreateParams,
  WorkCreateResult,
  WorkDiffParams,
  WorkDiffResult,
  WorkDiscardParams,
  WorkListParams,
  WorkListResult
} from "gm-protocol";
import { restore, snapshot } from "gm-kernel";
import { workRoot } from "./config";
import { fail } from "./errors";
import { assertRunId, assertWithin, projectDir } from "./paths";
import { emitEvent, storeFor } from "./core";

const EXCLUDED_NAMES = new Set([".gamemagic", "node_modules", "dist"]);
const MAX_DIFF_LINES = 3000;

function hashFile(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function toNative(root: string, rel: string): string {
  return path.join(root, rel.split("/").join(path.sep));
}

function collect(root: string, rel = "", out: string[] = []): string[] {
  if (!fs.existsSync(root)) {
    return out;
  }
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || EXCLUDED_NAMES.has(entry.name)) {
      continue;
    }
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      collect(full, childRel, out);
    } else if (entry.isFile()) {
      out.push(childRel);
    }
  }
  return out;
}

function splitLines(text: string): string[] {
  return text.length ? text.replace(/\r\n/g, "\n").split("\n") : [];
}

function diffCounts(
  oldText: string,
  newText: string
): { additions: number; deletions: number; unified: string } {
  if (oldText === newText) {
    return { additions: 0, deletions: 0, unified: "" };
  }
  const a = splitLines(oldText);
  const b = splitLines(newText);
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return { additions: b.length, deletions: a.length, unified: "" };
  }
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lcs = dp[0][0];
  // 用 LCS 回溯生成真正的按行 diff（只标出变化行 + 3 行上下文），
  // 而不是把整个新文件全标成 "+"。
  const script: Array<{ op: " " | "-" | "+"; text: string }> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      script.push({ op: " ", text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      script.push({ op: "-", text: a[i] });
      i += 1;
    } else {
      script.push({ op: "+", text: b[j] });
      j += 1;
    }
  }
  while (i < a.length) {
    script.push({ op: "-", text: a[i] });
    i += 1;
  }
  while (j < b.length) {
    script.push({ op: "+", text: b[j] });
    j += 1;
  }

  const CONTEXT = 3;
  const emit = (from: number, to: number): string[] => {
    const out: string[] = [];
    for (let k = from; k < to; k += 1) out.push(`${script[k].op}${script[k].text}`);
    return out;
  };
  const hunks: string[] = [];
  let k = 0;
  while (k < script.length) {
    if (script[k].op === " ") {
      k += 1;
      continue;
    }
    // 变化块：向前后各扩 CONTEXT 行上下文
    let start = Math.max(0, k - CONTEXT);
    let end = k;
    while (end < script.length && script[end].op !== " ") end += 1;
    let tail = end;
    while (tail < script.length && tail - end < CONTEXT && script[tail].op === " ") tail += 1;
    const body = emit(start, tail);
    // 计算该 hunk 在旧/新文件中的起始行与行数
    let oldStart = 1;
    let newStart = 1;
    for (let p = 0; p < start; p += 1) {
      if (script[p].op !== "+") oldStart += 1;
      if (script[p].op !== "-") newStart += 1;
    }
    const oldCount = body.filter((l) => !l.startsWith("+")).length;
    const newCount = body.filter((l) => !l.startsWith("-")).length;
    hunks.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    hunks.push(...body);
    k = tail;
  }
  const unified = `--- a\n+++ b\n${hunks.join("\n")}`;
  return { additions: b.length - lcs, deletions: a.length - lcs, unified };
}

function baselineDir(projectId: string): string {
  return path.join(workRoot(projectId), ".baseline");
}

function readBaseline(projectId: string, runId: string): Record<string, string> {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(baselineDir(projectId), `${runId}.json`), "utf8")
    ) as Record<string, string>;
  } catch {
    return {};
  }
}

export function workCreate(params: WorkCreateParams): WorkCreateResult {
  const projectRoot = projectDir(params.projectId);
  if (!fs.existsSync(projectRoot)) {
    fail("E_NOT_FOUND", "项目不存在");
  }
  const runId = params.runId
    ? assertRunId(params.runId)
    : `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const dest = path.join(workRoot(params.projectId), runId);
  if (fs.existsSync(dest)) {
    fail("E_CONFLICT", "副本已存在");
  }
  const files = collect(projectRoot);
  fs.mkdirSync(dest, { recursive: true });
  const baseline: Record<string, string> = {};
  for (const rel of files) {
    const from = toNative(projectRoot, rel);
    const to = toNative(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    baseline[rel] = hashFile(from);
  }
  fs.mkdirSync(baselineDir(params.projectId), { recursive: true });
  fs.writeFileSync(
    path.join(baselineDir(params.projectId), `${runId}.json`),
    JSON.stringify(baseline),
    "utf8"
  );
  emitEvent(params.projectId, "ai.run.started", { runId });
  return { runId, baseDir: dest, files: files.length };
}

export function workDiff(params: WorkDiffParams): WorkDiffResult {
  const projectRoot = projectDir(params.projectId);
  const runId = assertRunId(params.runId);
  const dest = path.join(workRoot(params.projectId), runId);
  if (!fs.existsSync(dest)) {
    fail("E_NOT_FOUND", "副本不存在");
  }
  const projectFiles = collect(projectRoot);
  const workFiles = collect(dest);
  const projectSet = new Set(projectFiles);
  const workSet = new Set(workFiles);
  const all = [...new Set([...projectFiles, ...workFiles])].sort();

  const files: DiffFile[] = [];
  const stats = { added: 0, modified: 0, deleted: 0 };

  for (const rel of all) {
    const inProject = projectSet.has(rel);
    const inWork = workSet.has(rel);
    const projectPath = toNative(projectRoot, rel);
    const workPath = toNative(dest, rel);
    let status: DiffFile["status"];
    if (inWork && !inProject) {
      status = "added";
    } else if (!inWork && inProject) {
      status = "deleted";
    } else if (hashFile(projectPath) !== hashFile(workPath)) {
      status = "modified";
    } else {
      continue;
    }
    const oldBuf = inProject ? fs.readFileSync(projectPath) : Buffer.alloc(0);
    const newBuf = inWork ? fs.readFileSync(workPath) : Buffer.alloc(0);
    const binary = oldBuf.includes(0) || newBuf.includes(0);
    let additions = 0;
    let deletions = 0;
    let unified = "";
    if (!binary) {
      const result = diffCounts(oldBuf.toString("utf8"), newBuf.toString("utf8"));
      additions = result.additions;
      deletions = result.deletions;
      unified = result.unified;
    }
    files.push({
      path: rel,
      status,
      additions,
      deletions,
      unified,
      binary,
      sizeOld: oldBuf.length,
      sizeNew: newBuf.length
    });
    stats[status] += 1;
  }

  return { files, stats };
}

export function workApply(params: WorkApplyParams): WorkApplyResult {
  // Only the cage may write to a real project. A direct caller must present a
  // complete, all-green seven-gate result or it is refused (audit #2).
  if (
    !Array.isArray(params.checks) ||
    params.checks.length !== 7 ||
    params.checks.some((check) => !check || check.ok !== true)
  ) {
    fail("E_CAGE_REQUIRED", "应用补丁必须经过七道笼子且全部通过");
  }
  const projectRoot = projectDir(params.projectId);
  const runId = assertRunId(params.runId);
  const dest = path.join(workRoot(params.projectId), runId);
  if (!fs.existsSync(dest)) {
    fail("E_NOT_FOUND", "副本不存在");
  }
  const diff = workDiff({ projectId: params.projectId, runId });
  let targets = diff.files;
  if (params.paths) {
    // Validate every declared path before filtering so traversal attempts are
    // rejected instead of silently ignored.
    for (const rel of params.paths) {
      assertWithin(projectRoot, rel);
      assertWithin(dest, rel);
    }
    // N1: the patch is the write whitelist. Any diff entry that the patch did
    // not declare (notably a deletion present only in the work-copy diff) is a
    // cage bypass attempt and must refuse the whole apply.
    const declared = new Set(params.paths.map((rel) => rel.replace(/\\/g, "/").replace(/^\.\//, "")));
    const undeclared = diff.files.filter((file) => !declared.has(file.path));
    if (undeclared.length) {
      fail(
        "E_CAGE_REQUIRED",
        `diff 含未在 patch 声明的路径，拒绝应用: ${undeclared.map((file) => file.path).join(", ")}`
      );
    }
    targets = diff.files.filter((file) => declared.has(file.path));
  }
  for (const file of targets) {
    assertWithin(projectRoot, file.path);
    assertWithin(dest, file.path);
  }

  const baseline = readBaseline(params.projectId, runId);
  for (const file of targets) {
    if (file.status === "added") {
      continue;
    }
    const projectPath = toNative(projectRoot, file.path);
    const expected = baseline[file.path];
    const current = fs.existsSync(projectPath) ? hashFile(projectPath) : null;
    if (expected !== undefined && current !== expected) {
      fail("E_CONFLICT", `文件在副本创建后被修改: ${file.path}`);
    }
  }

  const store = storeFor(params.projectId);
  const checkpoint = snapshot(store, "pre-ai-apply");
  try {
    for (const file of targets) {
      const projectPath = toNative(projectRoot, file.path);
      const workPath = toNative(dest, file.path);
      if (file.status === "deleted") {
        fs.rmSync(projectPath, { force: true });
        continue;
      }
      fs.mkdirSync(path.dirname(projectPath), { recursive: true });
      const tmp = path.join(path.dirname(projectPath), `.tmp-${randomBytes(4).toString("hex")}`);
      fs.copyFileSync(workPath, tmp);
      fs.rmSync(projectPath, { force: true });
      fs.renameSync(tmp, projectPath);
    }
  } catch (err) {
    restore(store, checkpoint.seq);
    emitEvent(params.projectId, "ai.patch.failed", {
      error: err instanceof Error ? err.message : String(err)
    });
    fail("E_INTERNAL", "应用补丁失败，已回滚");
  }

  emitEvent(params.projectId, "ai.patch.applied", {
    files: targets.map((file) => file.path),
    fileCount: targets.length,
    checkpointSeq: checkpoint.seq,
    ...(params.checks ? { checks: params.checks } : {})
  });
  return { applied: targets, checkpointSeq: checkpoint.seq };
}

export function workDiscard(params: WorkDiscardParams): { ok: true } {
  const runId = assertRunId(params.runId);
  const dest = path.join(workRoot(params.projectId), runId);
  if (!fs.existsSync(dest)) {
    fail("E_NOT_FOUND", "副本不存在");
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.rmSync(path.join(baselineDir(params.projectId), `${runId}.json`), { force: true });
  emitEvent(params.projectId, "ai.patch.discarded", { runId });
  return { ok: true };
}

export function workList(params: WorkListParams): WorkListResult {
  const base = workRoot(params.projectId);
  const runs: WorkListResult["runs"] = [];
  if (fs.existsSync(base)) {
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === ".baseline") {
        continue;
      }
      const full = path.join(base, entry.name);
      runs.push({
        runId: entry.name,
        createdAt: fs.statSync(full).birthtime.toISOString(),
        files: collect(full).length
      });
    }
  }
  return { runs };
}
