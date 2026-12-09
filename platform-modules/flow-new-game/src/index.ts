import type { ModContext, PathRef, TaskCheckpoint } from "gm-protocol";
import { RPC } from "gm-protocol";

const STEPS = ["create-dir", "copy-template", "snapshot-init", "replace-requirement", "init-meta", "snapshot"];

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeMarkdown(value: string): string {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeForFile(file: string, value: string): string {
  const ext = file.toLowerCase().slice(file.lastIndexOf("."));
  if (ext === ".html" || ext === ".htm") {
    return escapeHtml(value);
  }
  if (ext === ".md" || ext === ".markdown") {
    return escapeMarkdown(value);
  }
  return value;
}

function ref(projectId: string, rel: string): PathRef {
  return { root: "project", projectId, path: rel };
}

async function walk(ctx: ModContext, projectId: string, rel: string, out: string[]): Promise<string[]> {
  const listing = await ctx.rpc.call<{ entries: { name: string; kind: string }[] }>(RPC.fs.list, {
    ref: ref(projectId, rel)
  });
  for (const entry of listing.entries) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.kind === "dir") {
      if (entry.name === "node_modules" || entry.name === ".gamemagic" || entry.name === "dist") {
        continue;
      }
      await walk(ctx, projectId, child, out);
    } else {
      out.push(child);
    }
  }
  return out;
}

async function replaceRequirement(
  ctx: ModContext,
  projectId: string,
  requirement: string,
  name: string
): Promise<void> {
  const files = await walk(ctx, projectId, ".", []);
  for (const file of files) {
    const read = await ctx.rpc.call<{ content: string }>(RPC.fs.read, { ref: ref(projectId, file) });
    if (typeof read.content === "string") {
      const projectName = escapeForFile(file, name);
      const projectRequirement = escapeForFile(file, requirement);
      const replaced = read.content
        .split("{{PROJECT_NAME}}")
        .join(projectName)
        .split("{{REQUIREMENT}}")
        .join(projectRequirement);
      if (replaced !== read.content) {
        await ctx.rpc.call(RPC.fs.write, { ref: ref(projectId, file), content: replaced });
      }
    }
  }
}

export interface NewGameResult {
  id: string;
  checkpoints: TaskCheckpoint[];
}

export async function run(ctx: ModContext): Promise<NewGameResult> {
  const projectId = ctx.project.id;
  const requirement = ctx.project.requirement ?? "";
  const projectName = ctx.project.name ?? projectId;
  await ctx.append("task.started", { flow: "new", steps: STEPS });

  await ctx.rpc.call(RPC.fs.mkdir, { ref: ref(projectId, "."), recursive: true });
  await ctx.append("step.done", { step: "create-dir" });

  await ctx.rpc.call(RPC.fs.copy, {
    from: { root: "template", path: "." },
    to: ref(projectId, "."),
    exclude: ["node_modules", ".gamemagic"]
  });
  await ctx.append("step.done", { step: "copy-template" });

  const init = await ctx.rpc.call<{ seq: number; label: string; step: number }>(RPC.state.snapshot, {
    projectId,
    label: "init"
  });
  await ctx.append("step.done", { step: "snapshot-init", checkpoint: init.seq });

  await replaceRequirement(ctx, projectId, requirement, projectName);
  await ctx.append("step.done", { step: "replace-requirement" });

  for (const dir of ["events", "checkpoints", "notes"]) {
    await ctx.rpc.call(RPC.fs.mkdir, { ref: ref(projectId, `.gamemagic/${dir}`), recursive: true });
  }
  const config = {
    id: projectId,
    name: projectName,
    requirement,
    createdAt: new Date().toISOString(),
    envId: "meta3d-local-9gacdhjl439cff76"
  };
  await ctx.rpc.call(RPC.fs.write, {
    ref: ref(projectId, ".gamemagic/config.json"),
    content: JSON.stringify(config, null, 2)
  });
  await ctx.append("step.done", { step: "init-meta" });

  const scaffold = await ctx.rpc.call<{ seq: number; label: string; step: number }>(RPC.state.snapshot, {
    projectId,
    label: "scaffold"
  });
  await ctx.append("step.done", { step: "snapshot", checkpoint: scaffold.seq });

  const checkpoints: TaskCheckpoint[] = [
    { seq: init.seq, step: 0, label: init.label },
    { seq: scaffold.seq, step: STEPS.length - 1, label: scaffold.label }
  ];
  await ctx.rpc.call(RPC.state.taskPut, {
    projectId,
    task: { steps: STEPS, index: STEPS.length - 1, checkpoints, cursor: checkpoints.length - 1 }
  });

  await ctx.append("project.created", { name: config.name, requirement });
  await ctx.append("task.done", {});
  return { id: projectId, checkpoints };
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "flow-new-game activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
