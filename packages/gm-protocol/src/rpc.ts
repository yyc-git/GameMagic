import type { ErrorCode } from "./errors";
import type { GmEventType } from "./events";
import type { RawMessage } from "./trace";
// The shared RPC table is kind-agnostic, but a few wire payloads it *must*
// describe are owned by a kind (e.g. `work.cageApply` carries a CageSpec/Patch).
// Importing the type from the kind package is a necessary dependency at the RPC
// boundary, not the shared package re-exporting edit semantics.
import type { CageCheck } from "gm-protocol-edit";

export const RPC = {
  fs: {
    stat: "fs.stat",
    list: "fs.list",
    read: "fs.read",
    write: "fs.write",
    mkdir: "fs.mkdir",
    rm: "fs.rm",
    copy: "fs.copy"
  },
  proc: {
    exec: "proc.exec",
    spawn: "proc.spawn",
    poll: "proc.poll",
    kill: "proc.kill",
    logs: "proc.logs"
  },
  state: {
    snapshot: "state.snapshot",
    restore: "state.restore",
    checkpoints: "state.checkpoints",
    taskGet: "state.task.get",
    taskPut: "state.task.put",
    advance: "state.advance",
    undo: "state.undo",
    redo: "state.redo",
    eventsAppend: "state.events.append",
    eventsList: "state.events.list"
  },
  work: {
    create: "work.create",
    diff: "work.diff",
    apply: "work.apply",
    discard: "work.discard",
    list: "work.list",
    cageApply: "work.cageApply"
  },
  hermes: {
    status: "hermes.status",
    run: "hermes.run",
    sessions: "hermes.sessions",
    messages: "hermes.messages"
  },
  auth: {
    tcb: {
      status: "auth.tcb.status",
      ensure: "auth.tcb.ensure"
    }
  },
  sys: {
    health: "sys.health",
    describe: "sys.describe",
    agentProvision: "sys.agent.provision",
    platformModules: "sys.platformModules"
  },
  module: {
    run: "module.run"
  }
} as const;

export const RPC_METHODS: readonly string[] = [
  RPC.fs.stat,
  RPC.fs.list,
  RPC.fs.read,
  RPC.fs.write,
  RPC.fs.mkdir,
  RPC.fs.rm,
  RPC.fs.copy,
  RPC.proc.exec,
  RPC.proc.spawn,
  RPC.proc.poll,
  RPC.proc.kill,
  RPC.proc.logs,
  RPC.state.snapshot,
  RPC.state.restore,
  RPC.state.checkpoints,
  RPC.state.taskGet,
  RPC.state.taskPut,
  RPC.state.advance,
  RPC.state.undo,
  RPC.state.redo,
  RPC.state.eventsAppend,
  RPC.state.eventsList,
  RPC.work.create,
  RPC.work.diff,
  // work.apply is intentionally NOT exposed publicly: it may only be reached
  // through work.cageApply, which records the seven-gate result. Direct callers
  // get E_METHOD_NOT_FOUND from /api/rpc.
  RPC.work.discard,
  RPC.work.list,
  RPC.work.cageApply,
  RPC.hermes.status,
  RPC.hermes.run,
  RPC.hermes.sessions,
  RPC.hermes.messages,
  RPC.auth.tcb.status,
  RPC.auth.tcb.ensure,
  RPC.sys.health,
  RPC.sys.describe,
  RPC.sys.agentProvision,
  RPC.sys.platformModules,
  RPC.module.run
];

export type RpcMethod = (typeof RPC_METHODS)[number];

export type PathRoot = "project" | "template" | "asset" | "work" | "projects";

export interface PathRef {
  root: PathRoot;
  projectId?: string;
  runId?: string;
  assetId?: string;
  path: string;
}

export interface RpcRequest<P = Record<string, unknown>> {
  v: 1;
  id: string;
  modId: string;
  method: string;
  params: P;
}

export interface RpcError {
  code: ErrorCode;
  message: string;
  details?: unknown;
}

export interface RpcSuccess<R = unknown> {
  v: 1;
  id: string;
  ok: true;
  result: R;
}

export interface RpcFailure {
  v: 1;
  id: string;
  ok: false;
  error: RpcError;
}

export type RpcResponse<R = unknown> = RpcSuccess<R> | RpcFailure;

export interface TaskCheckpoint {
  seq: number;
  step: number;
  label: string;
}

export interface TaskState {
  steps: string[];
  index: number;
  checkpoints: TaskCheckpoint[];
  cursor: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: string;
  requirement?: string;
}

export interface DiffFile {
  path: string;
  status: "added" | "modified" | "deleted";
  additions: number;
  deletions: number;
  unified: string;
  binary: boolean;
  sizeOld: number;
  sizeNew: number;
}

export interface HermesStatus {
  available: boolean;
  version: string;
}

export type AgentSource = "env" | "path" | "system" | "repo" | "missing";

export interface AgentStatus {
  available: boolean;
  source: AgentSource;
  version: string;
  entry?: string;
  /** Isolated home used when the bundled agent (not the user's) runs. */
  hermesHome?: string;
  needDownload: boolean;
  minVersion: string;
}

export interface SysAgentProvisionResult {
  needDownload: boolean;
  sizeBytes: number;
  url: string;
  hint: string;
  minVersion: string;
  installed?: boolean;
  sha256?: string;
}

export interface TcbStatus {
  available: boolean;
  loggedIn: boolean;
  entry?: string;
  detail?: string;
}

export interface Health {
  ok: true;
  versions: { node: string; daemon: string; protocol: string };
  hermes: HermesStatus;
  agent: AgentStatus;
  tcb: TcbStatus;
}

export type HealthResponse = Health;

// fs.*

export interface FsStatParams {
  ref: PathRef;
}
export interface FsStatResult {
  kind: "file" | "dir";
  size: number;
  mtimeMs: number;
}

export interface FsListParams {
  ref: PathRef;
}
export interface FsListEntry {
  name: string;
  kind: "file" | "dir";
  size: number;
}
export interface FsListResult {
  entries: FsListEntry[];
}

export interface FsReadParams {
  ref: PathRef;
  encoding?: string;
  maxBytes?: number;
}
export interface FsReadResult {
  content: string;
  encoding: string;
  truncated: boolean;
  size: number;
}

export interface FsWriteParams {
  ref: PathRef;
  content: string;
  encoding?: string;
  createDirs?: boolean;
}
export interface FsWriteResult {
  bytes: number;
}

export interface FsMkdirParams {
  ref: PathRef;
  recursive?: boolean;
}
export interface FsRmParams {
  ref: PathRef;
  recursive?: boolean;
}
export interface FsCopyParams {
  from: PathRef;
  to: PathRef;
  overwrite?: boolean;
  exclude?: string[];
}
export interface FsCopyResult {
  files: number;
}

// proc.*

export interface ProcExecParams {
  cmd: string;
  args?: string[];
  cwd?: PathRef;
  env?: Record<string, string>;
  timeoutMs?: number;
  maxOutputBytes?: number;
}
export interface ProcExecResult {
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

export interface ProcSpawnParams {
  cmd: string;
  args?: string[];
  cwd?: PathRef;
  env?: Record<string, string>;
}
export interface ProcSpawnResult {
  jobId: string;
  pid?: number;
}

export interface ProcPollParams {
  jobId: string;
}
export interface ProcPollResult {
  status: "running" | "exited";
  exitCode?: number | null;
  pid?: number;
  stdoutTail: string;
  stderrTail: string;
}

export interface ProcKillParams {
  jobId: string;
  tree?: boolean;
}
export interface ProcLogsParams {
  jobId: string;
  sinceSeq?: number;
}
export interface ProcLogChunk {
  seq: number;
  stream: "stdout" | "stderr";
  text: string;
  ts: string;
}
export interface ProcLogsResult {
  chunks: ProcLogChunk[];
}

// state.*

export interface StateSnapshotParams {
  projectId: string;
  label: string;
  step?: number;
}
export interface StateSnapshotResult {
  seq: number;
  label: string;
  step: number;
}
export interface StateRestoreParams {
  projectId: string;
  seq: number;
}
export interface StateRestoreResult {
  ok: true;
  seq: number;
}
export interface StateTaskPutParams {
  projectId: string;
  task: TaskState;
}
export interface StateAdvanceParams {
  projectId: string;
}
export interface StateUndoParams {
  projectId: string;
}
export interface StateUndoResult {
  task: TaskState;
  restoredSeq: number;
  undoneStep: number;
}
export interface StateRedoParams {
  projectId: string;
}
export interface StateRedoResult {
  task: TaskState;
  restoredSeq: number;
  redoneStep: number;
}
export interface StateEventsAppendParams {
  projectId: string;
  type: GmEventType;
  payload?: Record<string, unknown>;
  actor?: string;
}
export interface StateEventsListParams {
  projectId: string;
}

// work.*

export interface WorkCreateParams {
  projectId: string;
  runId?: string;
}
export interface WorkCreateResult {
  runId: string;
  baseDir: string;
  files: number;
}
export interface WorkDiffParams {
  projectId: string;
  runId: string;
}
export interface WorkDiffResult {
  files: DiffFile[];
  stats: { added: number; modified: number; deleted: number };
}
export interface WorkApplyParams {
  projectId: string;
  runId: string;
  paths?: string[];
  mode?: "whole-file";
  /** Cage results recorded on the ai.patch.applied event (D38). */
  checks?: CageCheck[];
}
export interface WorkApplyResult {
  applied: DiffFile[];
  checkpointSeq: number;
}
export interface WorkDiscardParams {
  projectId: string;
  runId: string;
}
export interface WorkListParams {
  projectId: string;
}
export interface WorkListEntry {
  runId: string;
  createdAt: string;
  files: number;
}
export interface WorkListResult {
  runs: WorkListEntry[];
}

// `WorkCageApplyParams` / `WorkCageApplyResult` are edit-only shapes and now
// live in `gm-protocol-edit` (see its barrel). The RPC method name itself stays
// here because it is a shared wire primitive.

// hermes.* (types only in V0.2 round 1)

export type HermesClassification =
  | "hermes_missing"
  | "timeout"
  | "nonzero_exit"
  | "no_session"
  | "empty_messages"
  | "no_changes"
  | "apply_conflict"
  | "path_escape";

export interface HermesRunParams {
  projectId: string;
  prompt: string;
  runId?: string;
  timeoutMs?: number;
}
export interface HermesRunResult {
  runId: string;
  sessionId?: string;
  exitCode: number | null;
  timedOut: boolean;
  messages: RawMessage[];
  classification?: HermesClassification;
}
export interface HermesSessionsParams {
  cwd: string;
  sinceTs?: string;
  excludeIds?: string[];
}
export interface HermesSessionRow {
  id: string;
  cwd: string;
  startedAt: string;
  model?: string;
  title?: string;
  messageCount?: number;
}
export interface HermesMessagesParams {
  sessionId: string;
  limit?: number;
}

// auth.tcb.*

export interface AuthTcbStatusResult {
  loggedIn: boolean;
  available: boolean;
  entry?: string;
  detail?: string;
}
export interface AuthTcbEnsureParams {
  force?: boolean;
}
export interface AuthTcbEnsureResult {
  ok: boolean;
  method: "existing" | "apikey" | "none";
  hint?: string;
  entry?: string;
}

// module.*

export interface ModuleRunParams {
  kind: string;
  projectId: string;
  action?: "run" | "applyProposal" | "apply" | "discard";
  params?: Record<string, unknown>;
  runId?: string;
}

// sys.*

export interface SysHealthResult extends Health {}
export interface SysDescribeResult {
  protocolVersion: string;
  methods: string[];
}
