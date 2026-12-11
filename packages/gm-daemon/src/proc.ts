import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as path from "node:path";
import type {
  PathRef,
  ProcExecParams,
  ProcExecResult,
  ProcLogChunk,
  ProcLogsParams,
  ProcLogsResult,
  ProcPollParams,
  ProcPollResult,
  ProcSpawnParams,
  ProcSpawnResult
} from "gm-protocol";
import { repoRoot } from "./config";
import { assertSpawnEnv, sanitizeChildEnv } from "./env";
import { fail } from "./errors";
import { resolveRef } from "./paths";
import { resolveTcbEntry } from "./tcb";
import { registerChild } from "./core";

/** Resolved, daemon-owned tool entries are trusted even if outside cwd/repo. */
function isTrustedNodeScript(resolved: string): boolean {
  const trusted = [resolveTcbEntry(), process.env.GM_HERMES_ENTRY].filter(
    (value): value is string => typeof value === "string" && value.length > 0
  );
  return trusted.some((value) => path.resolve(value) === resolved);
}

function isWithin(base: string, target: string): boolean {
  const rel = path.relative(base, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

const ALLOWED_CMDS = new Set(["node", "tcb", "hermes"]);
const MAX_OUTPUT_BYTES = 1024 * 1024;
const MAX_LOG_CHUNKS = 2000;
const MAX_CHUNK_BYTES = 256 * 1024;
const MAX_JOBS = 200;
const JOB_TTL_AFTER_EXIT_MS = 60_000;

function assertCmd(cmd: unknown): string {
  if (typeof cmd !== "string" || !cmd) {
    fail("E_SPAWN_DENIED", "缺少命令");
  }
  if (/[\\/]/.test(cmd) || cmd.includes("..")) {
    fail("E_SPAWN_DENIED", "拒绝路径形式命令");
  }
  if (!ALLOWED_CMDS.has(cmd)) {
    fail("E_SPAWN_DENIED", `命令不在白名单: ${cmd}`);
  }
  return cmd;
}

/**
 * `node` is on the allow-list, but only as a script runner. Inline evaluation
 * flags and module preloading turn it back into an arbitrary-code engine, so
 * they are rejected outright (audit #6 / N4).
 */
function assertNodeArgs(args: string[], cwdBase: string): void {
  const dangerous = /^--(?:eval|print|input-type)(?:=|$)/;
  const preload = /^--(?:require|loader|experimental-loader|import)(?:=|$)/;
  // `node --run <script>` executes a package script with no positional script,
  // which bypasses the "only .js scripts inside allowed dirs" check (N4).
  const packageRunner = /^--run(?:=|$)/;
  let script: string | null = null;
  for (const arg of args) {
    if (arg === "--") {
      break;
    }
    if (!arg.startsWith("-")) {
      // First positional = script path; remaining args belong to the script.
      script = arg;
      break;
    }
    if (arg === "-r" || /^-r./.test(arg)) {
      fail("E_SPAWN_DENIED", `node 预加载参数被拒绝: ${arg}`);
    }
    if (preload.test(arg)) {
      fail("E_SPAWN_DENIED", `node 预加载参数被拒绝: ${arg}`);
    }
    if (packageRunner.test(arg)) {
      fail("E_SPAWN_DENIED", `node 包脚本执行参数被拒绝: ${arg}`);
    }
    if (/^-[ep]/.test(arg) || dangerous.test(arg)) {
      fail("E_SPAWN_DENIED", `node 内联执行参数被拒绝: ${arg}`);
    }
  }
  if (script === null) {
    // No positional script (e.g. `node --version`): harmless.
    return;
  }
  const resolved = path.isAbsolute(script) ? path.resolve(script) : path.resolve(cwdBase, script);
  // Trusted tools are resolved by name to extensionless npm bin scripts
  // (e.g. `@cloudbase/cli/bin/tcb`), so the extension rule must not apply to
  // them — the allow-list itself is the authorization. Checking the extension
  // first denied `node <...>/bin/tcb` and broke the trusted CLI (2026-12-09).
  const trusted = isTrustedNodeScript(resolved);
  if (!trusted && !/\.(?:c|m)?js$/i.test(script)) {
    fail("E_SPAWN_DENIED", `node 只允许执行 .js/.mjs/.cjs 脚本: ${script}`);
  }
  const allowed =
    trusted ||
    isWithin(cwdBase, resolved) ||
    isWithin(repoRoot(), resolved);
  if (!allowed) {
    fail("E_SPAWN_DENIED", "node 脚本必须位于允许的目录内");
  }
}

function assertArgs(cmd: string, args: unknown, cwdBase: string): string[] {
  if (args === undefined) {
    return [];
  }
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) {
    fail("E_BAD_REQUEST", "args 必须为 string 数组");
  }
  const list = args as string[];
  if (cmd === "node") {
    assertNodeArgs(list, cwdBase);
  }
  return list;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== "string" || !value) {
    fail("E_BAD_REQUEST", `缺少或非法的参数 ${name}`);
  }
  return value;
}

function cwdFor(cwd: PathRef | undefined): string {
  return cwd ? resolveRef(cwd, { write: true }) : repoRoot();
}

function sanitizeEnv(env: unknown): NodeJS.ProcessEnv {
  const overrides: Record<string, string> = {};
  if (env && typeof env === "object") {
    for (const [key, value] of Object.entries(env as Record<string, unknown>)) {
      if (typeof value === "string") {
        overrides[key] = value;
      }
    }
  }
  return sanitizeChildEnv(overrides);
}

function truncate(text: string, max: number): string {
  if (Buffer.byteLength(text, "utf8") <= max) {
    return text;
  }
  return Buffer.from(text, "utf8").subarray(0, max).toString("utf8");
}

export function procExec(params: ProcExecParams): ProcExecResult {
  const cmd = assertCmd(params.cmd);
  const cwd = cwdFor(params.cwd);
  const args = assertArgs(cmd, params.args, cwd);
  const timeoutMs = Math.max(1, Math.min(Number(params.timeoutMs) || 120000, 600000));
  const maxOutputBytes = Math.max(
    1024,
    Math.min(Number(params.maxOutputBytes) || MAX_OUTPUT_BYTES, MAX_OUTPUT_BYTES)
  );
  const started = Date.now();
  const result = spawnSync(cmd, args, {
    cwd,
    env: assertSpawnEnv(sanitizeEnv(params.env)),
    shell: false,
    windowsHide: true,
    timeout: timeoutMs,
    encoding: "utf8",
    maxBuffer: maxOutputBytes
  });
  const timedOut = Boolean(
    result.error && (result.error as NodeJS.ErrnoException).code === "ETIMEDOUT"
  );
  let stderr = result.stderr || "";
  if (result.error && !timedOut) {
    stderr = stderr || result.error.message;
  }
  return {
    exitCode: typeof result.status === "number" ? result.status : null,
    signal: result.signal ?? null,
    stdout: truncate(result.stdout || "", maxOutputBytes),
    stderr: truncate(stderr, maxOutputBytes),
    durationMs: Date.now() - started,
    timedOut
  };
}

interface ProcJob {
  child: ReturnType<typeof spawn>;
  pid?: number;
  status: "running" | "exited";
  exitCode: number | null;
  chunks: ProcLogChunk[];
  chunkBytes: number;
  stdoutTail: string;
  stderrTail: string;
}

const jobs = new Map<string, ProcJob>();

function evictJobsIfNeeded(): void {
  if (jobs.size <= MAX_JOBS) {
    return;
  }
  for (const [id, job] of jobs) {
    if (jobs.size <= MAX_JOBS) {
      break;
    }
    if (job.status === "exited") {
      jobs.delete(id);
    }
  }
}

function appendChunk(job: ProcJob, stream: "stdout" | "stderr", text: string): void {
  job.chunks.push({
    seq: job.chunks.length + 1,
    stream,
    text,
    ts: new Date().toISOString()
  });
  job.chunkBytes += Buffer.byteLength(text, "utf8");
  while (
    job.chunks.length > MAX_LOG_CHUNKS ||
    (job.chunkBytes > MAX_CHUNK_BYTES && job.chunks.length > 1)
  ) {
    const dropped = job.chunks.shift();
    if (!dropped) {
      break;
    }
    job.chunkBytes -= Buffer.byteLength(dropped.text, "utf8");
  }
}

function scheduleJobCleanup(jobId: string): void {
  const timer = setTimeout(() => {
    jobs.delete(jobId);
  }, JOB_TTL_AFTER_EXIT_MS);
  if (typeof timer.unref === "function") {
    timer.unref();
  }
}

export function procSpawn(params: ProcSpawnParams): ProcSpawnResult {
  const cmd = assertCmd(params.cmd);
  const cwd = cwdFor(params.cwd);
  const args = assertArgs(cmd, params.args, cwd);
  const jobId = randomUUID();
  const child = spawn(cmd, args, {
    cwd,
    env: assertSpawnEnv(sanitizeEnv(params.env)),
    shell: false,
    windowsHide: true
  });
  const job: ProcJob = {
    child,
    pid: child.pid,
    status: "running",
    exitCode: null,
    chunks: [],
    chunkBytes: 0,
    stdoutTail: "",
    stderrTail: ""
  };
  const capture = (stream: "stdout" | "stderr") => (buffer: Buffer) => {
    const text = buffer.toString("utf8");
    if (stream === "stdout") {
      job.stdoutTail = (job.stdoutTail + text).slice(-4096);
    } else {
      job.stderrTail = (job.stderrTail + text).slice(-4096);
    }
    appendChunk(job, stream, text);
  };
  child.stdout?.on("data", capture("stdout"));
  child.stderr?.on("data", capture("stderr"));
  child.on("exit", (code) => {
    job.status = "exited";
    job.exitCode = typeof code === "number" ? code : null;
    scheduleJobCleanup(jobId);
  });
  child.on("error", (err) => {
    job.status = "exited";
    job.stderrTail = (job.stderrTail + err.message).slice(-4096);
    scheduleJobCleanup(jobId);
  });
  jobs.set(jobId, job);
  evictJobsIfNeeded();
  registerChild(child as unknown as Parameters<typeof registerChild>[0]);
  return { jobId, pid: child.pid };
}

export function procPoll(params: ProcPollParams): ProcPollResult {
  const job = jobs.get(requireString(params.jobId, "jobId"));
  if (!job) {
    fail("E_NOT_FOUND", "进程不存在");
  }
  return {
    status: job.status,
    exitCode: job.exitCode,
    pid: job.pid,
    stdoutTail: job.stdoutTail,
    stderrTail: job.stderrTail
  };
}

export function procKill(params: { jobId: string; tree?: boolean }): { ok: true } {
  const job = jobs.get(requireString(params.jobId, "jobId"));
  if (!job) {
    fail("E_NOT_FOUND", "进程不存在");
  }
  try {
    if (process.platform === "win32" && job.pid) {
      spawnSync("taskkill", ["/PID", String(job.pid), "/T", "/F"], {
        windowsHide: true,
        env: assertSpawnEnv(sanitizeChildEnv())
      });
    } else {
      job.child.kill();
    }
  } catch {
    // best effort
  }
  job.status = "exited";
  return { ok: true };
}

export function procLogs(params: ProcLogsParams): ProcLogsResult {
  const job = jobs.get(requireString(params.jobId, "jobId"));
  if (!job) {
    fail("E_NOT_FOUND", "进程不存在");
  }
  const since = Number(params.sinceSeq) || 0;
  return { chunks: job.chunks.filter((chunk) => chunk.seq > since) };
}
