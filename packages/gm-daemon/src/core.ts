import { exec } from "node:child_process";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  appendEvent,
  loadModules,
  loadTask,
  readEvents,
  restore,
  saveTask,
  snapshot,
  undo as kernelUndo
} from "../../gm-kernel/src";
import type { KernelEvent, Store, TaskState } from "../../gm-kernel/src";
import type {
  GmEvent,
  HealthResponse,
  HermesStatus,
  ProjectSummary,
  RunResult,
  ShipResult
} from "../../gm-shared/src";
import { moduleRoots, META_DIR, projectsRoot, templateDir } from "./config";

interface FlowAction {
  create: "create";
  run: "run";
  ship: "ship";
}

export const ACTION: FlowAction = { create: "create", run: "run", ship: "ship" };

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
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
      } else {
        child.kill();
      }
    } catch {
      // best effort
    }
  }
  children.clear();
}

export function storeFor(projectId: string): Store {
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

export function listProjects(): ProjectSummary[] {
  const root = projectsRoot();
  if (!fs.existsSync(root)) {
    return [];
  }
  const out: ProjectSummary[] = [];
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    if (!ent.isDirectory()) {
      continue;
    }
    const meta = path.join(root, ent.name, META_DIR);
    if (!fs.existsSync(meta)) {
      continue;
    }
    const config = readConfig(ent.name);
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

function buildContext(data: {
  id: string;
  name?: string;
  requirement?: string;
}): Record<string, unknown> {
  const store = storeFor(data.id);
  const append = (type: string, payload: Record<string, unknown> = {}, actor = "platform") => {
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

function runFlow(action: string, data: {
  id: string;
  name?: string;
  requirement?: string;
}): Promise<unknown> {
  const found = loadModules(moduleRoots()).find(
    (item) =>
      item.manifest.kind === "platform-flow" &&
      (item.manifest.params as Record<string, unknown> | undefined)?.action === action
  );
  if (!found) {
    throw new Error(`未找到流程模组: ${action}`);
  }
  const mod = require(found.entry) as { run?: (ctx: Record<string, unknown>) => unknown };
  if (typeof mod.run !== "function") {
    throw new Error(`流程模组缺少 run(): ${found.manifest.id}`);
  }
  return Promise.resolve(mod.run(buildContext(data)));
}

export async function createProject(input: {
  name: string;
  requirement: string;
}): Promise<{ id: string; name: string }> {
  const name = String(input.name || "").trim();
  const requirement = String(input.requirement || "");
  if (!name) {
    throw new Error("缺少项目名");
  }
  if (!requirement.trim()) {
    throw new Error("缺少需求描述");
  }
  const id = toProjectId(name);
  if (fs.existsSync(storeFor(id).root)) {
    throw new Error(`项目已存在: ${id}`);
  }
  await runFlow(ACTION.create, { id, name, requirement });
  return { id, name };
}

export async function runProject(projectId: string): Promise<RunResult> {
  const result = (await runFlow(ACTION.run, { id: projectId })) as RunResult;
  if (!result || !result.url) {
    throw new Error("运行流程没有返回 URL");
  }
  return result;
}

export async function shipProject(projectId: string): Promise<ShipResult> {
  return (await runFlow(ACTION.ship, { id: projectId })) as ShipResult;
}

export function undoProject(projectId: string): TaskState {
  const store = storeFor(projectId);
  const task = loadTask(store);
  if (!task) {
    throw new Error("没有可撤销的任务");
  }
  const next = kernelUndo(store, task);
  const event = appendEvent(store, {
    type: "task.undo",
    actor: "user",
    payload: { index: next.index, steps: next.steps }
  });
  broadcast(projectId, event);
  return next;
}

let healthCache: { at: number; value: HealthResponse } | null = null;

export async function health(): Promise<HealthResponse> {
  if (healthCache && Date.now() - healthCache.at < 10000) {
    return healthCache.value;
  }
  const value: HealthResponse = { ok: true, hermes: await probeHermes() };
  healthCache = { at: Date.now(), value };
  return value;
}

function probeHermes(): Promise<HermesStatus> {
  return new Promise((resolve) => {
    exec(
      "hermes --version",
      { timeout: 5000, windowsHide: true },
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
