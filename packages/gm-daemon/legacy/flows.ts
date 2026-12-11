import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { listCheckpoints } from "gm-kernel";
import { assertSpawnEnv, sanitizeChildEnv } from "../src/env";

/**
 * V0.1 legacy flows. Kept only to serve `GM_ARCH=v01` for one transition
 * release (Q12/D17). V0.2 browser modules under platform-modules/ are the
 * canonical flows; nothing here is loaded in the default v02 architecture.
 */

export interface LegacyContext {
  projectId: string;
  projectDir: string;
  templateDir: string;
  metaDir: string;
  name?: string;
  requirement?: string;
  append(type: string, payload?: Record<string, unknown>): unknown;
  snapshot(label: string): { seq: number; label: string };
  saveTask(task: Record<string, unknown>): unknown;
  loadTask(): Record<string, unknown> | null;
  registerChild(child: unknown): void;
  readEvents?(): unknown[];
  store?: { root: string; metaDir: string };
}

function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeMarkdown(value: unknown): string {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeForFile(file: string, value: unknown): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".html" || ext === ".htm") {
    return escapeHtml(value);
  }
  if (ext === ".md" || ext === ".markdown") {
    return escapeMarkdown(value);
  }
  return String(value);
}

function replaceInTree(dir: string, metaDir: string, from: string, rawValue: unknown): void {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === metaDir || ent.name === "node_modules") {
      continue;
    }
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      replaceInTree(full, metaDir, from, rawValue);
      continue;
    }
    if (!ent.isFile()) {
      continue;
    }
    const text = fs.readFileSync(full, "utf8");
    if (text.includes(from)) {
      const to = escapeForFile(full, rawValue);
      fs.writeFileSync(full, text.split(from).join(to), "utf8");
    }
  }
}

export async function create(ctx: LegacyContext): Promise<unknown> {
  const dir = ctx.projectDir;
  const steps = ["create-dir", "copy-template", "replace-placeholders", "snapshot", "init-meta"];
  ctx.append("task.started", { flow: "new", steps });

  fs.mkdirSync(dir, { recursive: true });
  ctx.append("step.done", { step: "create-dir" });

  fs.cpSync(ctx.templateDir, dir, { recursive: true });
  ctx.append("step.done", { step: "copy-template" });

  replaceInTree(dir, ctx.metaDir, "{{REQUIREMENT}}", ctx.requirement);
  replaceInTree(dir, ctx.metaDir, "{{PROJECT_NAME}}", ctx.name ?? ctx.projectId);
  ctx.append("step.done", { step: "replace-placeholders" });

  const checkpoint = ctx.snapshot("scaffold");
  ctx.append("step.done", { step: "snapshot", checkpoint: checkpoint.seq });

  fs.mkdirSync(path.join(dir, ctx.metaDir, "events"), { recursive: true });
  fs.mkdirSync(path.join(dir, ctx.metaDir, "checkpoints"), { recursive: true });
  fs.mkdirSync(path.join(dir, ctx.metaDir, "notes"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ctx.metaDir, "config.json"),
    JSON.stringify(
      {
        id: ctx.projectId,
        name: ctx.name,
        requirement: ctx.requirement,
        createdAt: new Date().toISOString(),
        envId: "meta3d-local-9gacdhjl439cff76"
      },
      null,
      2
    ),
    "utf8"
  );
  ctx.append("step.done", { step: "init-meta" });

  ctx.saveTask({
    steps,
    index: steps.length - 1,
    checkpoints: [{ seq: checkpoint.seq, step: 3, label: checkpoint.label }]
  });

  ctx.append("project.created", { name: ctx.name, requirement: ctx.requirement });
  ctx.append("task.done", {});
  return { id: ctx.projectId };
}

function waitFor(url: string, attempts: number): Promise<void> {
  return new Promise((resolveCall, reject) => {
    const tick = (left: number) => {
      fetch(url)
        .then((res) => (res.ok ? resolveCall() : Promise.reject(new Error("not ready"))))
        .catch(() => {
          if (left <= 0) {
            reject(new Error("服务未就绪"));
            return;
          }
          setTimeout(() => tick(left - 1), 100);
        });
    };
    tick(attempts);
  });
}

export async function run(ctx: LegacyContext): Promise<{ url: string; pid?: number }> {
  ctx.append("task.started", { flow: "run", steps: ["start-server", "wait-ready"] });
  const entry = path.join(ctx.projectDir, "dist", "server.js");
  if (!fs.existsSync(entry)) {
    ctx.append("error.run", { flow: "run", message: "缺少 dist/server.js，请先构建模板" });
    throw new Error("缺少 dist/server.js，请先运行 yarn build:templates");
  }
  let lastError = "";
  for (let port = 43200; port < 43210; port += 1) {
    const child = spawn(process.execPath, [entry], {
      cwd: ctx.projectDir,
      // N2: v01 legacy is still a spawn site; never hand the daemon's full env
      // (and its credentials) to the generated server.
      env: assertSpawnEnv(sanitizeChildEnv({ PORT: String(port) })),
      stdio: "ignore",
      windowsHide: true,
      shell: false
    });
    ctx.registerChild(child);
    ctx.append("step.done", { step: "start-server", port, pid: child.pid });
    const url = `http://127.0.0.1:${port}/`;
    try {
      await waitFor(url, 50);
      ctx.append("step.done", { step: "wait-ready", url });
      ctx.append("run.started", { url, pid: child.pid });
      ctx.append("task.done", {});
      return { url, pid: child.pid };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      try {
        child.kill();
      } catch {
        // best effort
      }
    }
  }
  ctx.append("error.run", { flow: "run", message: lastError });
  throw new Error(`没有可用端口: ${lastError}`);
}

export const checkpointCount = listCheckpoints;
