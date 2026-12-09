import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type {
  HermesClassification,
  HermesMessagesParams,
  HermesRunParams,
  HermesRunResult,
  HermesSessionRow,
  HermesSessionsParams,
  HermesStatus,
  RawMessage
} from "gm-protocol";
import { DEFAULT_HERMES_TIMEOUT_MS } from "gm-protocol";
import { hermesDbPath } from "./config";
import { assertSpawnEnv, sanitizeChildEnv } from "./env";
import { emitEvent } from "./core";
import { RpcFailure } from "./errors";
import { workCreate, workDiff, workDiscard } from "./work";
import { probeAgentEntry, withIsolatedHome } from "../../gm-agent/src/index";

/**
 * Extra slack before the hard deadline force-resolves a spawn whose `exit`
 * event never arrived. Kept small so a stuck run fails fast instead of hanging.
 */
export const HARD_DEADLINE_GRACE_MS = 8000;

/** `hermes --version` spawnSync result is cached briefly: it blocks the daemon
 * event loop for ~5s on this machine, and sys.health is polled by the UI. */
const HERMES_STATUS_TTL_MS = 30000;

let hermesStatusCache: { at: number; value: HermesStatus } | null = null;

interface SqliteDb {
  prepare(sql: string): {
    all(...params: unknown[]): Record<string, unknown>[];
  };
  exec?(sql: string): void;
  close(): void;
}

function openDb(): SqliteDb | null {
  const file = hermesDbPath();
  if (!fs.existsSync(file)) {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DatabaseSync } = require("node:sqlite") as {
      DatabaseSync: new (file: string, opts?: { readOnly?: boolean }) => SqliteDb;
    };
    const db = new DatabaseSync(file, { readOnly: true });
    db.exec?.("PRAGMA busy_timeout=5000;");
    return db;
  } catch {
    return null;
  }
}

function normalizeCwd(value: string): string {
  return path
    .resolve(String(value || ""))
    .replace(/\\/g, "/")
    .replace(/\/+$/, "")
    .toLowerCase();
}

function parseJson(value: unknown): unknown {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return value;
      }
    }
  }
  return value ?? null;
}

function toIso(value: unknown): string {
  if (typeof value === "number") {
    return new Date(value < 1e12 ? value * 1000 : value).toISOString();
  }
  if (typeof value === "string" && value) {
    const num = Number(value);
    if (!Number.isNaN(num) && /^\d+$/.test(value)) {
      return new Date(num < 1e12 ? num * 1000 : num).toISOString();
    }
    return value;
  }
  return new Date(0).toISOString();
}

export interface HermesCommand {
  cmd: string;
  args: string[];
  entry?: string;
}

function knownHermesPath(): string | null {
  const candidates = [
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "hermes", "bin", "hermes.exe")
      : "",
    process.env.USERPROFILE
      ? path.join(process.env.USERPROFILE, ".local", "bin", "hermes.exe")
      : "",
    process.env.APPDATA ? path.join(process.env.APPDATA, "hermes", "bin", "hermes.exe") : ""
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveHermesCommand(extra: string[] = []): HermesCommand {
  const probe = probeAgentEntry();
  if (probe) {
    if (/\.(c|m)?js$|\.ts$/.test(probe.entry)) {
      return { cmd: "node", args: [probe.entry, ...extra], entry: probe.entry };
    }
    return { cmd: probe.entry, args: extra, entry: probe.entry };
  }
  const entry = process.env.GM_HERMES_ENTRY;
  if (entry && fs.existsSync(entry)) {
    if (/\.(c|m)?js$|\.ts$/.test(entry)) {
      return { cmd: "node", args: [entry, ...extra], entry };
    }
    return { cmd: entry, args: extra, entry };
  }
  const known = knownHermesPath();
  if (known) {
    return { cmd: known, args: extra, entry: known };
  }
  return { cmd: "hermes", args: extra };
}

export function hermesStatus(): HermesStatus {
  // `spawnSync` below blocks the event loop (~5s on this machine), and the UI
  // polls sys.health. Cache the probe so repeated health checks stay cheap.
  // NEVER cache a negative result: a transient probe failure would otherwise
  // keep reporting `available:false` for the whole TTL, and `hermes.run` turns
  // that into `hermes_missing` — a false failure the user cannot recover from
  // without restarting the daemon (2026-12-09 真机实测).
  const cached = hermesStatusCache;
  if (cached && cached.value.available && Date.now() - cached.at < HERMES_STATUS_TTL_MS) {
    return cached.value;
  }
  const value = probeHermesStatus();
  hermesStatusCache = value.available ? { at: Date.now(), value } : null;
  return value;
}

function probeHermesStatus(): HermesStatus {
  const command = resolveHermesCommand(["--version"]);
  const result = spawnSync(command.cmd, command.args, {
    // `--version` still spawns the agent binary; never hand it cloud creds.
    env: assertSpawnEnv(sanitizeChildEnv()),
    encoding: "utf8",
    timeout: 8000,
    windowsHide: true,
    shell: false
  });
  if (result.error || result.status !== 0) {
    return { available: false, version: "" };
  }
  const output = `${result.stdout || ""}${result.stderr || ""}`.trim();
  const match = /(\d+\.\d+\.\d+)/.exec(output);
  return { available: true, version: match ? match[1] : output.split(/\r?\n/)[0] || "" };
}

export function hermesSessions(params: HermesSessionsParams): HermesSessionRow[] {
  const db = openDb();
  if (!db) {
    throw new RpcFailure("E_HERMES_UNAVAILABLE", "找不到 hermes state.db");
  }
  try {
    const exclude = new Set(params.excludeIds ?? []);
    const rows = db
      .prepare(
        "SELECT id, cwd, started_at, model, title, message_count FROM sessions ORDER BY started_at DESC LIMIT 500"
      )
      .all();
    const target = normalizeCwd(params.cwd);
    return rows
      .filter((row) => !exclude.has(String(row.id)))
      .filter((row) => normalizeCwd(String(row.cwd ?? "")) === target)
      .filter((row) => !params.sinceTs || String(row.started_at ?? "") >= params.sinceTs)
      .map((row) => ({
        id: String(row.id),
        cwd: String(row.cwd ?? ""),
        startedAt: toIso(row.started_at),
        model: row.model ? String(row.model) : undefined,
        title: row.title ? String(row.title) : undefined,
        messageCount: typeof row.message_count === "number" ? row.message_count : undefined
      }));
  } finally {
    db.close();
  }
}

export function hermesMessages(params: HermesMessagesParams): RawMessage[] {
  const db = openDb();
  if (!db) {
    throw new RpcFailure("E_HERMES_UNAVAILABLE", "找不到 hermes state.db");
  }
  try {
    const limit = Math.max(1, Math.min(Number(params.limit) || 5000, 20000));
    const rows = db
      .prepare(
        "SELECT id, session_id, role, content, reasoning, reasoning_content, reasoning_details, tool_calls, tool_name, display_kind, timestamp FROM messages WHERE session_id = ? ORDER BY id ASC LIMIT ?"
      )
      .all(params.sessionId, limit);
    return rows.map((row) => ({
      id: String(row.id),
      role: String(row.role) as RawMessage["role"],
      content: row.content == null ? null : String(row.content),
      reasoning: row.reasoning == null ? null : String(row.reasoning),
      reasoningContent: row.reasoning_content == null ? null : String(row.reasoning_content),
      reasoningDetails: parseJson(row.reasoning_details),
      toolCalls: parseJson(row.tool_calls),
      toolName: row.tool_name == null ? null : String(row.tool_name),
      displayKind: row.display_kind == null ? null : String(row.display_kind),
      ts: toIso(row.timestamp)
    }));
  } finally {
    db.close();
  }
}

function allSessionIds(): Set<string> {
  const db = openDb();
  if (!db) {
    return new Set();
  }
  try {
    const rows = db.prepare("SELECT id FROM sessions").all();
    return new Set(rows.map((row) => String(row.id)));
  } catch {
    return new Set();
  } finally {
    db.close();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function killTree(child: ReturnType<typeof spawn>): void {
  try {
    if (process.platform === "win32" && child.pid) {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        env: assertSpawnEnv(sanitizeChildEnv())
      });
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    // best effort
  }
}

/** Best-effort cleanup of a failed run's copy. Never throws. */
function discardFailedRun(projectId: string, runId: string): void {
  if (!runId) {
    return;
  }
  try {
    workDiscard({ projectId, runId });
  } catch {
    // A missing copy is already the desired end state; ignore any failure here.
  }
}

interface SpawnOutcome {
  exitCode: number | null;
  timedOut: boolean;
  stderr: string;
}

export function spawnHermes(
  command: HermesCommand,
  cwd: string,
  timeoutMs: number
): Promise<SpawnOutcome> {
  const hardDeadlineMs = Math.max(1, timeoutMs) + HARD_DEADLINE_GRACE_MS;
  return new Promise((resolve) => {
    const child = spawn(command.cmd, command.args, {
      cwd,
      shell: false,
      windowsHide: true,
      // The model runner is untrusted with respect to credentials: pass only a
      // filtered environment (audit #5), never the daemon's GM_TCB_*/GM_TEO_*.
      env: withIsolatedHome(sanitizeChildEnv(), command.entry ?? command.cmd)
    });
    let stderr = "";
    const collect = (buffer: Buffer) => {
      stderr = (stderr + buffer.toString("utf8")).slice(-4096);
    };
    child.stderr?.on("data", collect);
    let timedOut = false;
    let settled = false;
    const finish = (exitCode: number | null, reason?: string) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      clearTimeout(hardTimer);
      if (reason) {
        stderr = (stderr + `\n[spawnHermes] ${reason}`).slice(-4096);
      }
      resolve({ exitCode, timedOut, stderr });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, Math.max(1, timeoutMs));
    // Hard deadline: `child.on("exit")` is not guaranteed to fire (the child may
    // hand its stdio or process tree to a detached grandchild, and taskkill can
    // fail on protected binaries). Without this backstop a run can hang forever
    // even though the soft timer fired — the promise never resolves and the UI
    // sits on "hermes 正在副本中运行…" indefinitely (2026-12-09 M 阶段实测).
    const hardTimer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      finish(null, "hard deadline reached; resolving without exit event");
    }, hardDeadlineMs);
    child.on("exit", (code) => finish(typeof code === "number" ? code : null));
    child.on("error", (err) => {
      stderr = (stderr + err.message).slice(-4096);
      finish(null);
    });
  });
}

async function locateSession(
  cwd: string,
  baseline: Set<string>
): Promise<HermesSessionRow | null> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      const rows = hermesSessions({ cwd, excludeIds: [...baseline] });
      if (rows.length) {
        return rows[0];
      }
    } catch {
      // database may be locked while hermes commits; retry
    }
    await sleep(250);
  }
  return null;
}

export async function hermesRun(params: HermesRunParams): Promise<HermesRunResult> {
  const status = hermesStatus();
  if (!status.available) {
    emitEvent(params.projectId, "ai.run.failed", { reason: "hermes_missing" });
    return {
      runId: params.runId ?? "",
      exitCode: null,
      timedOut: false,
      messages: [],
      classification: "hermes_missing"
    };
  }

  const created = workCreate({ projectId: params.projectId, runId: params.runId });
  const runId = created.runId;
  const workDir = created.baseDir;
  const baseline = allSessionIds();
  const timeoutMs = Math.max(1, Number(params.timeoutMs) || DEFAULT_HERMES_TIMEOUT_MS);

  // NOTE: `--safe-mode` requires an explicit --model in Hermes v0.23 and would
  // otherwise fail with "read no profile default". V0.2 runs one-shot without it.
  const command = resolveHermesCommand(["-z", params.prompt, "--in", workDir]);
  const outcome = await spawnHermes(command, workDir, timeoutMs);

  const classify = (value: HermesClassification, sessionId?: string): HermesRunResult => {
    emitEvent(params.projectId, "ai.run.failed", { runId, reason: value });
    // Failed run leaves a throwaway copy behind. Clean it so repeated failures
    // don't pile up orphan work dirs (2026-12-09 M 阶段实测：一次项目里堆了 5 个)。
    discardFailedRun(params.projectId, runId);
    return {
      runId,
      sessionId,
      exitCode: outcome.exitCode,
      timedOut: outcome.timedOut,
      messages: [],
      classification: value
    };
  };

  if (outcome.timedOut) {
    return classify("timeout");
  }

  const session = await locateSession(workDir, baseline);
  if (!session) {
    return classify("no_session");
  }

  let messages: RawMessage[] = [];
  for (let attempt = 0; attempt < 10 && !messages.length; attempt += 1) {
    try {
      messages = hermesMessages({ sessionId: session.id });
    } catch {
      messages = [];
    }
    if (!messages.length) {
      await sleep(200);
    }
  }
  if (!messages.length) {
    return classify("empty_messages", session.id);
  }
  if (outcome.exitCode !== 0) {
    emitEvent(params.projectId, "ai.run.failed", {
      runId,
      reason: "nonzero_exit",
      exitCode: outcome.exitCode
    });
    return {
      runId,
      sessionId: session.id,
      exitCode: outcome.exitCode,
      timedOut: false,
      messages,
      classification: "nonzero_exit"
    };
  }

  let classification: HermesClassification | undefined;
  try {
    const diff = workDiff({ projectId: params.projectId, runId });
    if (!diff.files.length) {
      classification = "no_changes";
    }
  } catch {
    classification = undefined;
  }

  emitEvent(params.projectId, "ai.run.finished", {
    runId,
    sessionId: session.id,
    messageCount: messages.length,
    classification: classification ?? "ok"
  });
  return {
    runId,
    sessionId: session.id,
    exitCode: outcome.exitCode,
    timedOut: false,
    messages,
    classification
  };
}
