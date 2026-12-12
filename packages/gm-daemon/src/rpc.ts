import * as fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import * as path from "node:path";
import type { ErrorCode, Health, ModContext, PathRef, TaskState } from "gm-protocol";
import { GM_PROTOCOL_VERSION, makeRpcClient, RPC, RPC_METHODS } from "gm-protocol";
import { runKind, type KindInput } from "../../gm-flow-runtime/src/index";
import {
  advance as kernelAdvance,
  listCheckpoints,
  loadTask,
  readEvents,
  redo as kernelRedo,
  restore,
  saveTask,
  snapshot,
  undo as kernelUndo
} from "gm-kernel";
import { DAEMON_VERSION, META_DIR } from "./config";
import { fail, isRpcFailure, RpcFailure } from "./errors";
import { identifyToken, readTokenHeader, type TokenPrincipal } from "./token";
import { resolveRef } from "./paths";
import { procExec, procKill, procLogs, procPoll, procSpawn } from "./proc";
import { workCreate, workDiff, workDiscard, workList } from "./work";
import { emitEvent, listProjects, storeFor } from "./core";
import { hermesMessages, hermesRun, hermesSessions, hermesStatus } from "./hermes";
import { resolveTcbEntry, tcbEnsure, tcbStatus } from "./tcb";
import { detectAgent, provisionDescriptor } from "../../gm-agent/src/index";
import { cageAndApply } from "./cage";
import { loadPlatformRegistry, platformModulesView } from "./platform-registry";

const MAX_BODY_BYTES = 1024 * 1024;

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(text);
}

function sendError(
  res: ServerResponse,
  status: number,
  code: ErrorCode,
  message: string,
  id = "",
  details?: unknown
): void {
  sendJson(res, status, { v: 1, id, ok: false, error: { code, message, details } });
}

function readBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    req.on("data", (chunk: Buffer) => {
      if (settled) {
        return;
      }
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        settled = true;
        req.resume();
        reject(new RpcFailure("E_PAYLOAD_TOO_LARGE", "请求体过大"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new RpcFailure("E_BAD_REQUEST", "JSON 解析失败"));
      }
    });
    req.on("error", (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

// fs.*

function fsStat(params: any): unknown {
  const target = resolveRef(requireRef(params.ref, "ref"));
  if (!fs.existsSync(target)) {
    fail("E_NOT_FOUND", "文件不存在");
  }
  const stat = fs.statSync(target);
  return {
    kind: stat.isDirectory() ? "dir" : "file",
    size: stat.size,
    mtimeMs: stat.mtimeMs
  };
}

function fsList(params: any): unknown {
  const target = resolveRef(requireRef(params.ref, "ref"));
  if (!fs.existsSync(target)) {
    fail("E_NOT_FOUND", "目录不存在");
  }
  const entries = fs.readdirSync(target, { withFileTypes: true }).map((entry) => {
    let size = 0;
    try {
      size = fs.statSync(path.join(target, entry.name)).size;
    } catch {
      size = 0;
    }
    return { name: entry.name, kind: entry.isDirectory() ? "dir" : "file", size };
  });
  return { entries };
}

function fsRead(params: any): unknown {
  const target = resolveRef(requireRef(params.ref, "ref"));
  if (!fs.existsSync(target)) {
    fail("E_NOT_FOUND", "文件不存在");
  }
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    fail("E_BAD_REQUEST", "目标是目录");
  }
  if (params.maxBytes !== undefined && !Number.isFinite(Number(params.maxBytes))) {
    fail("E_BAD_REQUEST", "maxBytes 必须是数字");
  }
  const maxBytes = Number(params.maxBytes) || 5 * 1024 * 1024;
  if (stat.size > maxBytes) {
    fail("E_PAYLOAD_TOO_LARGE", "文件过大");
  }
  const encoding = params.encoding || "utf8";
  const content = fs.readFileSync(target, { encoding: encoding as BufferEncoding });
  return { content, encoding, truncated: false, size: stat.size };
}

function fsWrite(params: any): unknown {
  const target = resolveRef(requireRef(params.ref, "ref"), { write: true });
  if (params.createDirs !== false) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const encoding = params.encoding || "utf8";
  fs.writeFileSync(target, requireStringAllowEmpty(params.content, "content"), {
    encoding: encoding as BufferEncoding
  });
  return { bytes: fs.statSync(target).size };
}

function fsMkdir(params: any): unknown {
  const target = resolveRef(requireRef(params.ref, "ref"), { write: true });
  fs.mkdirSync(target, { recursive: params.recursive !== false });
  return { ok: true };
}

function fsRm(params: any): unknown {
  const target = resolveRef(requireRef(params.ref, "ref"), { write: true });
  fs.rmSync(target, { recursive: params.recursive !== false, force: true });
  return { ok: true };
}

function fsCopy(params: any): unknown {
  const from = resolveRef(requireRef(params.from, "from"));
  const to = resolveRef(requireRef(params.to, "to"), { write: true });
  if (params.exclude !== undefined && !Array.isArray(params.exclude)) {
    fail("E_BAD_REQUEST", "exclude 必须是数组");
  }
  if (Array.isArray(params.exclude) && params.exclude.some((item: unknown) => typeof item !== "string")) {
    fail("E_BAD_REQUEST", "exclude 必须是字符串数组");
  }
  const exclude = new Set<string>(Array.isArray(params.exclude) ? params.exclude : []);
  let files = 0;
  const walk = (src: string, dst: string): void => {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || exclude.has(entry.name)) {
        continue;
      }
      const s = path.join(src, entry.name);
      const d = path.join(dst, entry.name);
      if (entry.isDirectory()) {
        walk(s, d);
      } else if (entry.isFile()) {
        if (params.overwrite === false && fs.existsSync(d)) {
          continue;
        }
        fs.copyFileSync(s, d);
        files += 1;
      }
    }
  };
  walk(from, to);
  return { files };
}

// runtime guards (audit #15)

function requireString(value: unknown, name: string): string {
  if (typeof value !== "string" || !value) {
    fail("E_BAD_REQUEST", `缺少或非法的参数 ${name}`);
  }
  return value;
}

function requireStringAllowEmpty(value: unknown, name: string): string {
  if (typeof value !== "string") {
    fail("E_BAD_REQUEST", `参数 ${name} 必须是字符串`);
  }
  return value;
}

function requireObject(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("E_BAD_REQUEST", `参数 ${name} 必须是对象`);
  }
  return value as Record<string, unknown>;
}

const PATH_ROOTS = new Set(["project", "template", "asset", "work", "projects"]);

function requireRef(value: unknown, name: string): PathRef {
  const ref = requireObject(value, name);
  if (typeof ref.root !== "string" || !PATH_ROOTS.has(ref.root)) {
    fail("E_BAD_REQUEST", `参数 ${name}.root 必须是 project/template/asset/work/projects`);
  }
  if (typeof ref.path !== "string") {
    fail("E_BAD_REQUEST", `参数 ${name}.path 必须是字符串`);
  }
  return ref as unknown as PathRef;
}

function requireFiniteNumber(value: unknown, name: string): number {
  const num = Number(value);
  if (value === undefined || value === null || value === "" || !Number.isFinite(num)) {
    fail("E_BAD_REQUEST", `参数 ${name} 必须是数字`);
  }
  return num;
}

function requireTaskState(value: unknown): TaskState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("E_BAD_REQUEST", "task 必须是对象");
  }
  const task = value as Partial<TaskState>;
  if (!Array.isArray(task.steps) || task.steps.some((step) => typeof step !== "string")) {
    fail("E_BAD_REQUEST", "task.steps 必须是字符串数组");
  }
  if (typeof task.index !== "number" || !Number.isFinite(task.index)) {
    fail("E_BAD_REQUEST", "task.index 必须是数字");
  }
  if (
    !Array.isArray(task.checkpoints) ||
    task.checkpoints.some(
      (cp) =>
        !cp ||
        typeof cp.seq !== "number" ||
        typeof cp.step !== "number" ||
        typeof cp.label !== "string"
    )
  ) {
    fail("E_BAD_REQUEST", "task.checkpoints 结构非法");
  }
  if (typeof task.cursor !== "number" || !Number.isFinite(task.cursor)) {
    fail("E_BAD_REQUEST", "task.cursor 必须是数字");
  }
  return task as TaskState;
}

// state.*

function stateSnapshot(params: any): unknown {
  const label = params.label === undefined ? "checkpoint" : requireString(params.label, "label");
  if (params.step !== undefined) {
    requireFiniteNumber(params.step, "step");
  }
  const cp = snapshot(storeFor(params.projectId), label);
  return { seq: cp.seq, label: cp.label, step: typeof params.step === "number" ? params.step : 0 };
}

function stateRestore(params: any): unknown {
  const seq = requireFiniteNumber(params.seq, "seq");
  restore(storeFor(params.projectId), seq);
  return { ok: true, seq };
}

function stateCheckpoints(params: any): unknown {
  const store = storeFor(params.projectId);
  const task = loadTask(store);
  if (task) {
    return task.checkpoints;
  }
  return listCheckpoints(store).map((cp) => ({ seq: cp.seq, step: 0, label: cp.label }));
}

function stateTaskGet(params: any): unknown {
  return loadTask(storeFor(params.projectId));
}

function stateTaskPut(params: any): unknown {
  const store = storeFor(params.projectId);
  saveTask(store, requireTaskState(params.task));
  return loadTask(store);
}

function stateAdvance(params: any): unknown {
  const store = storeFor(params.projectId);
  const task = loadTask(store);
  if (!task) {
    fail("E_CONFLICT", "没有任务");
  }
  const next = kernelAdvance(store, task);
  emitEvent(params.projectId, "step.done", { index: next.index, step: next.checkpoints[next.cursor]?.label });
  return next;
}

function stateUndo(params: any): unknown {
  const store = storeFor(params.projectId);
  const task = loadTask(store);
  if (!task) {
    fail("E_CONFLICT", "没有任务");
  }
  if (task.cursor <= 0) {
    fail("E_CONFLICT", "nothing to undo");
  }
  const fromStep = task.index;
  const target = task.checkpoints[task.cursor - 1];
  const undone = task.checkpoints[task.cursor];
  const next = kernelUndo(store, task);
  emitEvent(
    params.projectId,
    "task.undo",
    { fromStep, toStep: next.index, undoneStep: undone?.step ?? null },
    "user"
  );
  return { task: next, restoredSeq: target?.seq ?? 0, undoneStep: undone?.step ?? 0 };
}

function stateRedo(params: any): unknown {
  const store = storeFor(params.projectId);
  const task = loadTask(store);
  if (!task) {
    fail("E_CONFLICT", "没有任务");
  }
  if (task.cursor >= task.checkpoints.length - 1) {
    fail("E_CONFLICT", "nothing to redo");
  }
  const fromStep = task.index;
  const target = task.checkpoints[task.cursor + 1];
  const next = kernelRedo(store, task);
  emitEvent(
    params.projectId,
    "task.redo",
    { fromStep, toStep: next.index, redoneStep: target?.step ?? null },
    "user"
  );
  return { task: next, restoredSeq: target?.seq ?? 0, redoneStep: target?.step ?? 0 };
}

function stateEventsList(params: any): unknown {
  return readEvents(storeFor(params.projectId));
}

// module.*

/**
 * Runtime-executed module invocation. Modules are pure JSON; the daemon runs
 * the kind executor and backs the module's RPC client with the in-process
 * dispatcher (never a loopback HTTP call).
 */
async function moduleRun(params: any): Promise<unknown> {
  const projectId = requireString(params.projectId, "projectId");
  if (typeof params.kind !== "string") {
    fail("E_BAD_REQUEST", "参数 kind 必须是字符串");
  }
  const project = listProjects().find((item) => item.id === projectId);
  const rpcClient = makeRpcClient(<R = unknown>(method: string, rpcParams?: unknown) =>
    dispatch(method, (rpcParams as Record<string, unknown>) ?? {}, "ui") as Promise<R>
  );
  const ctx: ModContext = {
    modId: "gm-daemon",
    protocolVersion: GM_PROTOCOL_VERSION,
    project: {
      id: projectId,
      name: project?.name ?? projectId,
      requirement: project?.requirement
    },
    rpc: rpcClient,
    events: {
      list: () => dispatch(RPC.state.eventsList, { projectId }, "ui") as Promise<never>,
      subscribe: () => () => undefined
    },
    ui: { mount: () => undefined, toast: () => undefined },
    append: (type, payload = {}) =>
      dispatch(RPC.state.eventsAppend, { projectId, type, payload }, "ui") as Promise<never>,
    log: () => undefined
  };
  const input: KindInput = {
    action: params.action,
    params: params.params ?? {},
    runId: params.runId
  };
  return runKind(params.kind, ctx, input, { registry: loadPlatformRegistry().registry });
}

// sys.*

function sysPlatformModules(): unknown {
  return platformModulesView(loadPlatformRegistry());
}

function sysHealth(): Health {
  // Keep health fast: availability only. Login state is queried on demand via
  // auth.tcb.status (which may shell out to the tcb CLI).
  const entry = resolveTcbEntry();
  return {
    ok: true,
    versions: { node: process.version, daemon: DAEMON_VERSION, protocol: GM_PROTOCOL_VERSION },
    hermes: hermesStatus(),
    agent: detectAgent(),
    tcb: { available: Boolean(entry), loggedIn: false, entry: entry ?? undefined }
  };
}

// dispatch

const PROJECT_SCOPED_METHODS = new Set<string>([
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
  RPC.work.discard,
  RPC.work.list,
  RPC.work.cageApply,
  RPC.hermes.run
]);

/** Write methods that are legitimate only inside the isolated work root. */
const MCP_WORK_WRITE_METHODS = new Set<string>([RPC.fs.write, RPC.fs.mkdir, RPC.fs.rm]);

/**
 * N3b: the MCP capability set is a fail-closed allow-list, not a deny-list of
 * a few known write methods. Anything that can mutate the real project or its
 * state — `state.*` writes, `proc.*`, `hermes.run`, `auth.tcb.*`,
 * `work.discard` — is absent, so a newly added RPC method is denied until it is
 * deliberately classified. The only sanctioned real-project writer is
 * `work.cageApply`, which passes the seven gates; the UI token keeps full
 * capability.
 */
const MCP_ALLOWED_METHODS = new Set<string>([
  // project read-only
  RPC.fs.stat,
  RPC.fs.list,
  RPC.fs.read,
  // work-root writes/diagnostics
  RPC.fs.write,
  RPC.fs.mkdir,
  RPC.fs.rm,
  RPC.fs.copy,
  RPC.work.create,
  RPC.work.diff,
  RPC.work.list,
  RPC.work.cageApply,
  // read-only state
  RPC.state.checkpoints,
  RPC.state.taskGet,
  RPC.state.eventsList,
  // read-only hermes/sys
  RPC.hermes.status,
  RPC.hermes.sessions,
  RPC.hermes.messages,
  RPC.sys.health,
  RPC.sys.describe
]);

function enforceMcpCapability(method: string, params: any): void {
  if (!MCP_ALLOWED_METHODS.has(method)) {
    fail("E_FORBIDDEN", `MCP token 不允许调用 ${method}`);
  }
  if (method === RPC.fs.copy) {
    if (params?.from?.root === "project" || params?.to?.root === "project") {
      fail("E_FORBIDDEN", "MCP token 不允许对 project 根执行 fs.copy");
    }
    return;
  }
  if (MCP_WORK_WRITE_METHODS.has(method) && params?.ref?.root !== "work") {
    fail("E_FORBIDDEN", "MCP token 只允许写入 work 根，project 根只读");
  }
}

export async function dispatch(
  method: string,
  params: any,
  principal: TokenPrincipal = "ui"
): Promise<unknown> {
  if (!params || typeof params !== "object") {
    fail("E_BAD_REQUEST", "params 必须是对象");
  }
  if (principal === "mcp") {
    enforceMcpCapability(method, params);
  }
  if (PROJECT_SCOPED_METHODS.has(method)) {
    requireString(params.projectId, "projectId");
  }
  if (method === RPC.state.eventsAppend) {
    requireString(params.type, "type");
    if (params.payload !== undefined) {
      requireObject(params.payload, "payload");
    }
  }
  if (method === RPC.hermes.run) {
    requireString(params.prompt, "prompt");
  }
  switch (method) {
    case RPC.fs.stat:
      return fsStat(params);
    case RPC.fs.list:
      return fsList(params);
    case RPC.fs.read:
      return fsRead(params);
    case RPC.fs.write:
      return fsWrite(params);
    case RPC.fs.mkdir:
      return fsMkdir(params);
    case RPC.fs.rm:
      return fsRm(params);
    case RPC.fs.copy:
      return fsCopy(params);
    case RPC.proc.exec:
      return procExec(params);
    case RPC.proc.spawn:
      return procSpawn(params);
    case RPC.proc.poll:
      return procPoll(params);
    case RPC.proc.kill:
      return procKill(params);
    case RPC.proc.logs:
      return procLogs(params);
    case RPC.state.snapshot:
      return stateSnapshot(params);
    case RPC.state.restore:
      return stateRestore(params);
    case RPC.state.checkpoints:
      return stateCheckpoints(params);
    case RPC.state.taskGet:
      return stateTaskGet(params);
    case RPC.state.taskPut:
      return stateTaskPut(params);
    case RPC.state.advance:
      return stateAdvance(params);
    case RPC.state.undo:
      return stateUndo(params);
    case RPC.state.redo:
      return stateRedo(params);
    case RPC.state.eventsAppend:
      return emitEvent(params.projectId, params.type, params.payload || {}, params.actor);
    case RPC.state.eventsList:
      return stateEventsList(params);
    case RPC.work.create:
      return workCreate(params);
    case RPC.work.diff:
      return workDiff(params);
    // RPC.work.apply is not dispatchable from the public surface; the only
    // writer is cageAndApply -> workApply (audit #2).
    case RPC.work.discard:
      return workDiscard(params);
    case RPC.work.list:
      return workList(params);
    case RPC.work.cageApply:
      return cageAndApply(params);
    case RPC.hermes.status:
      return hermesStatus();
    case RPC.hermes.run:
      return hermesRun(params);
    case RPC.hermes.sessions:
      return hermesSessions(params);
    case RPC.hermes.messages:
      return hermesMessages(params);
    case RPC.auth.tcb.status:
      return tcbStatus();
    case RPC.auth.tcb.ensure:
      return tcbEnsure(params);
    case RPC.sys.health:
      return sysHealth();
    case RPC.sys.agentProvision:
      return provisionDescriptor();
    case RPC.sys.platformModules:
      return sysPlatformModules();
    case RPC.module.run:
      return moduleRun(params);
    case RPC.sys.describe:
      return { protocolVersion: GM_PROTOCOL_VERSION, methods: [...RPC_METHODS] };
    default:
      return fail("E_METHOD_NOT_FOUND", `未知方法: ${method}`);
  }
}

export async function handleRpc(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const principal = identifyToken(readTokenHeader(req));
  if (!principal) {
    sendError(res, 401, "E_UNAUTHORIZED", "缺少或错误的 X-GM-Token");
    return;
  }

  let payload: any;
  try {
    payload = await readBody(req);
  } catch (err) {
    if (isRpcFailure(err)) {
      sendError(res, err.status, err.code, err.message);
    } else {
      sendError(res, 400, "E_BAD_REQUEST", "请求体读取失败");
    }
    return;
  }

  const id = typeof payload?.id === "string" ? payload.id : "";
  const method = payload?.method;
  if (typeof method !== "string" || !RPC_METHODS.includes(method)) {
    sendError(res, 404, "E_METHOD_NOT_FOUND", `未知方法: ${String(method)}`, id);
    return;
  }

  try {
    const result = await dispatch(method, payload?.params ?? {}, principal);
    sendJson(res, 200, { v: 1, id, ok: true, result });
  } catch (err) {
    if (isRpcFailure(err)) {
      sendError(res, err.status, err.code, err.message, id, err.details);
    } else {
      sendError(res, 500, "E_INTERNAL", err instanceof Error ? err.message : String(err), id);
    }
  }
}
