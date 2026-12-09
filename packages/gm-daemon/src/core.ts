import { exec, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  appendEvent,
  listCheckpoints,
  loadModules,
  loadTask,
  readEvents,
  restore,
  saveTask,
  snapshot
} from "gm-kernel";
import { GM_PROTOCOL_VERSION } from "gm-protocol";
import type { KernelEvent, Store, TaskState } from "gm-kernel";
import type {
  GmEvent,
  GmEventType,
  HealthResponse,
  HermesStatus,
  ProjectSummary,
  RunResult,
  ShipResult
} from "gm-shared";
import { arch, DAEMON_VERSION, moduleRoots, META_DIR, projectsRoot, templateDir } from "./config";
import { assertSpawnEnv, sanitizeChildEnv } from "./env";
import { detectAgent } from "../../gm-agent/src/index";

type LegacyFlows = typeof import("../legacy/flows");

/**
 * N7: legacy v0.1 flows are loaded only when arch() is v01. Under the default
 * v02 architecture the module is never required, so it is not linked at all.
 */
function legacyFlows(): LegacyFlows {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require("../legacy/flows") as LegacyFlows;
}

interface SseClient {
  write: (chunk: string) => void;
}

const sseClients = new Set<SseClient>();
const children = new Set<{ pid?: number; on: (evt: string, cb: () => void) => void; kill: () => void }>();

export function addSseClient(client: SseClient): void {
  sseClients.add(client);
}

export function removeSseClient(client: SseClient): void {
  sseClients.delete(client);
}

export function broadcast(projectId: string, event: KernelEvent): void {
  const payload = `data: ${JSON.stringify({ projectId, event })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

export function emitEvent(
  projectId: string,
  type: GmEventType,
  payload: Record<string, unknown> = {},
  actor = "platform"
): GmEvent {
  const event = appendEvent(storeFor(projectId), { type, payload, actor });
  broadcast(projectId, event);
  return event;
}

export function registerChild(child: {
  pid?: number;
  on: (evt: string, cb: () => void) => void;
  kill: () => void;
}): void {
  children.add(child);
  child.on("exit", () => children.delete(child));
}

export function killChildren(): void {
  for (const child of children) {
    try {
      if (process.platform === "win32" && child.pid) {
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          windowsHide: true,
          env: assertSpawnEnv(sanitizeChildEnv())
        });
      } else {
        child.kill();
      }
    } catch {
      // best effort
    }
  }
  children.clear();
}

export function assertProjectId(projectId: string): void {
  if (
    !projectId ||
    /[\u0000-\u001f]/.test(projectId) ||
    projectId.includes("..") ||
    /[/\\:]/.test(projectId)
  ) {
    throw new Error("项目 id 不合法");
  }
  const base = path.resolve(projectsRoot());
  const resolved = path.resolve(base, projectId);
  const rel = path.relative(base, resolved);
  if (rel === "" || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    throw new Error("项目 id 不合法");
  }
}

export function storeFor(projectId: string): Store {
  assertProjectId(projectId);
  return { root: path.join(projectsRoot(), projectId), metaDir: META_DIR };
}

export function toProjectId(name: string): string {
  const id = String(name || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-");
  if (!id || id === "." || id === "..") {
    throw new Error("项目名不合法");
  }
  return id;
}

function readConfig(projectId: string): Record<string, unknown> {
  const file = path.join(storeFor(projectId).root, META_DIR, "config.json");
  if (!fs.existsSync(file)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function writeConfig(projectId: string, config: Record<string, unknown>): void {
  const metaDir = path.join(storeFor(projectId).root, META_DIR);
  fs.mkdirSync(metaDir, { recursive: true });
  fs.writeFileSync(path.join(metaDir, "config.json"), JSON.stringify(config, null, 2), "utf8");
}

function isRevoked(projectId: string): boolean {
  return readConfig(projectId).revoked === true;
}

export function listProjects(): ProjectSummary[] {
  const root = projectsRoot();
  if (!fs.existsSync(root)) {
    return [];
  }
  const out: ProjectSummary[] = [];
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    if (!ent.isDirectory() || ent.name.startsWith(".")) {
      continue;
    }
    const meta = path.join(root, ent.name, META_DIR);
    if (!fs.existsSync(meta)) {
      continue;
    }
    if (!fs.existsSync(path.join(meta, "config.json"))) {
      continue;
    }
    const config = readConfig(ent.name);
    if (config.revoked === true) {
      continue;
    }
    const stat = fs.statSync(path.join(root, ent.name));
    out.push({
      id: ent.name,
      name: typeof config.name === "string" ? config.name : ent.name,
      createdAt:
        typeof config.createdAt === "string" ? config.createdAt : stat.birthtime.toISOString(),
      requirement: typeof config.requirement === "string" ? config.requirement : undefined
    });
  }
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return out;
}

export function getEvents(projectId: string): GmEvent[] {
  return readEvents(storeFor(projectId));
}

export interface ModEntry {
  id: string;
  dir: string;
  manifest: Record<string, unknown>;
  entryUrl: string;
}

export function listMods(): ModEntry[] {
  const out: ModEntry[] = [];
  for (const loaded of loadModules(moduleRoots())) {
    let manifest: Record<string, unknown>;
    try {
      manifest = JSON.parse(
        fs.readFileSync(path.join(loaded.dir, "module.json"), "utf8")
      ) as Record<string, unknown>;
    } catch {
      continue;
    }
    const entry = String(manifest.entry ?? "").replace(/^\.?\//, "");
    out.push({
      id: String(manifest.id ?? loaded.manifest.id),
      dir: loaded.dir,
      manifest,
      entryUrl: `/mods/${manifest.id}/${entry}`
    });
  }
  return out;
}

function buildContext(data: {
  id: string;
  name?: string;
  requirement?: string;
}): Record<string, unknown> {
  const store = storeFor(data.id);
  const append = (type: GmEventType, payload: Record<string, unknown> = {}, actor = "platform") => {
    const event = appendEvent(store, { type, payload, actor });
    broadcast(data.id, event);
    return event;
  };
  return {
    projectId: data.id,
    projectDir: store.root,
    name: data.name,
    requirement: data.requirement,
    projectsRoot: projectsRoot(),
    templateDir: templateDir(),
    metaDir: META_DIR,
    append,
    snapshot: (label: string) => snapshot(store, label),
    readEvents: () => readEvents(store),
    restore: (seq: number) => restore(store, seq),
    loadTask: () => loadTask(store),
    saveTask: (task: TaskState) => saveTask(store, task),
    registerChild
  };
}

function invokeLegacyModule(action: string, data: {
  id: string;
  name?: string;
  requirement?: string;
}): Promise<unknown> {
  if (arch() !== "v01") {
    return Promise.reject(new Error("v0.2 架构不加载 legacy 流程"));
  }
  const context = buildContext(data);
  const flows = legacyFlows();
  if (action === "create") {
    return Promise.resolve(flows.create(context as never));
  }
  if (action === "run") {
    return Promise.resolve(flows.run(context as never));
  }
  if (action === "ship") {
    return Promise.resolve(flows.ship(context as never));
  }
  throw new Error(`未找到流程模组: ${action}`);
}

export function flowRoute(action: string): string | null {
  if (arch() !== "v01") {
    return null;
  }
  return legacyFlows().routeFor(action);
}

function recordCreateError(projectId: string | null, message: string): void {
  try {
    let store: Store = { root: projectsRoot(), metaDir: META_DIR };
    if (projectId) {
      const candidate = storeFor(projectId);
      if (fs.existsSync(candidate.root)) {
        store = candidate;
      }
    }
    const event = appendEvent(store, {
      type: "error.create",
      actor: "user",
      payload: { projectId: projectId ?? "", message }
    });
    broadcast(projectId ?? "", event);
  } catch {
    // best effort: do not mask the original validation error
  }
}

export async function createProject(input: {
  name: string;
  requirement: string;
}): Promise<{ id: string; name: string }> {
  const name = String(input.name || "").trim();
  const requirement = String(input.requirement || "");
  if (!name) {
    recordCreateError(null, "缺少项目名");
    throw new Error("缺少项目名");
  }
  let id: string;
  try {
    id = toProjectId(name);
  } catch (err) {
    recordCreateError(null, err instanceof Error ? err.message : String(err));
    throw err;
  }
  if (!requirement.trim()) {
    recordCreateError(id, "缺少需求描述");
    throw new Error("缺少需求描述");
  }
  if (fs.existsSync(storeFor(id).root)) {
    recordCreateError(id, `项目已存在: ${id}`);
    throw new Error(`项目已存在: ${id}`);
  }
  await invokeLegacyModule("create", { id, name, requirement });
  return { id, name };
}

export async function runProject(projectId: string): Promise<RunResult> {
  if (isRevoked(projectId)) {
    throw new Error("项目已撤销，无法运行");
  }
  const result = (await invokeLegacyModule("run", { id: projectId })) as RunResult;
  if (!result || !result.url) {
    throw new Error("运行流程没有返回 URL");
  }
  return result;
}

export async function shipProject(projectId: string): Promise<ShipResult> {
  if (isRevoked(projectId)) {
    throw new Error("项目已撤销，无法部署");
  }
  return (await invokeLegacyModule("ship", { id: projectId })) as ShipResult;
}

export function undoProject(projectId: string): TaskState {
  const store = storeFor(projectId);
  const task = loadTask(store);
  if (!task) {
    throw new Error("没有可撤销的任务");
  }
  const fromStep = task.index;
  const cp = task.checkpoints[task.checkpoints.length - 1];
  if (!cp) {
    throw new Error("nothing to undo");
  }
  const undoneSteps = task.steps.slice(cp.step + 1, fromStep + 1);
  const target = listCheckpoints(store).find((item) => item.seq === cp.seq);
  restore(store, cp.seq);
  if (target) {
    fs.rmSync(target.dir, { recursive: true, force: true });
  }
  task.checkpoints.pop();
  task.cursor = task.checkpoints.length - 1;
  task.index = cp.step;
  saveTask(store, task);
  const next = task;
  const event = appendEvent(store, {
    type: "task.undo",
    actor: "user",
    payload: { fromStep, toStep: next.index, undoneSteps }
  });
  broadcast(projectId, event);
  if (next.checkpoints.length === 0) {
    const config = readConfig(projectId);
    config.revoked = true;
    writeConfig(projectId, config);
    const revoked = appendEvent(store, {
      type: "project.revoked",
      actor: "user",
      payload: { id: projectId }
    });
    broadcast(projectId, revoked);
  }
  return next;
}

let healthCache: { at: number; value: HealthResponse } | null = null;

export async function health(): Promise<HealthResponse> {
  if (healthCache && Date.now() - healthCache.at < 10000) {
    return healthCache.value;
  }
  const value: HealthResponse = {
    ok: true,
    versions: { node: process.version, daemon: DAEMON_VERSION, protocol: GM_PROTOCOL_VERSION },
    hermes: await probeHermes(),
    agent: detectAgent(),
    tcb: { available: Boolean(process.env.GM_TCB_ENTRY), loggedIn: false }
  };
  healthCache = { at: Date.now(), value };
  return value;
}

function probeHermes(): Promise<HermesStatus> {
  return new Promise((resolve) => {
    exec(
      "hermes --version",
      // The probe spawns the agent binary; strip credentials (audit N2).
      { timeout: 5000, windowsHide: true, env: assertSpawnEnv(sanitizeChildEnv()) },
      (err, stdout) => {
        if (err) {
          resolve({ available: false, version: "" });
          return;
        }
        const match = /(\d+\.\d+\.\d+)/.exec(stdout);
        resolve({
          available: true,
          version: match ? match[1] : stdout.split(/\r?\n/)[0].trim()
        });
      }
    );
  });
}
