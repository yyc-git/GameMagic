import type { PathRef } from "gm-protocol";
import { RPC } from "gm-protocol";
import type { OpContext, OpHandler, OpResult } from "../executor";
import { opFail, stringArray, stringValue } from "./util";

function ref(projectId: string, path: string): PathRef {
  return { root: "project", projectId, path };
}

/**
 * Explicit same-name rebuild of old revoked data: clear the stale business
 * files plus task/checkpoints/archive so the directory is not silently reused.
 */
async function clearRevokedProject(input: OpContext, projectId: string): Promise<boolean> {
  let config: { revoked?: boolean };
  try {
    const read = await input.ctx.rpc.call<{ content: string }>(RPC.fs.read, {
      ref: ref(projectId, ".gamemagic/config.json")
    });
    config = JSON.parse(read.content) as { revoked?: boolean };
  } catch {
    return false;
  }
  if (config.revoked !== true) {
    return false;
  }
  let entries: { name: string; kind: string }[] = [];
  try {
    const listing = await input.ctx.rpc.call<{ entries: { name: string; kind: string }[] }>(
      RPC.fs.list,
      { ref: ref(projectId, ".") }
    );
    entries = listing.entries;
  } catch {
    entries = [];
  }
  for (const entry of entries) {
    if (entry.name === ".gamemagic") {
      continue;
    }
    await input.ctx.rpc.call(RPC.fs.rm, {
      ref: ref(projectId, entry.name),
      recursive: true
    });
  }
  for (const name of ["task.json", "checkpoints", "checkpoints-archive", "config.json"]) {
    await input.ctx.rpc.call(RPC.fs.rm, {
      ref: ref(projectId, `.gamemagic/${name}`),
      recursive: true
    });
  }
  return true;
}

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

/** Node `path.extname` semantics without pulling a node builtin into the browser bundle. */
function extname(file: string): string {
  const base = file.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot);
}

function escapeForFile(file: string, value: string): string {
  const ext = extname(file).toLowerCase();
  if (ext === ".html" || ext === ".htm") {
    return escapeHtml(value);
  }
  if (ext === ".md" || ext === ".markdown") {
    return escapeMarkdown(value);
  }
  return value;
}

async function walk(
  input: OpContext,
  projectId: string,
  rel: string,
  out: string[]
): Promise<string[]> {
  const listing = await input.ctx.rpc.call<{
    entries: { name: string; kind: string }[];
  }>(RPC.fs.list, { ref: ref(projectId, rel) });
  for (const entry of listing.entries) {
    const child = rel && rel !== "." ? `${rel}/${entry.name}` : entry.name;
    if (entry.kind === "dir") {
      if (entry.name === "node_modules" || entry.name === ".gamemagic" || entry.name === "dist") {
        continue;
      }
      await walk(input, projectId, child, out);
    } else {
      out.push(child);
    }
  }
  return out;
}

function placeholderValues(input: OpContext): Record<string, string> {
  const name =
    stringValue(input.invocation.name) ?? input.ctx.project.name ?? input.ctx.project.id;
  const requirement =
    stringValue(input.invocation.requirement) ?? input.ctx.project.requirement ?? "";
  return { PROJECT_NAME: name, REQUIREMENT: requirement };
}

const instantiate: OpHandler = async (input): Promise<OpResult> => {
  const projectId = input.ctx.project.id;
  const assetId =
    stringValue(input.params.asset) ??
    (input.def.assets ? input.def.assets.template : undefined);
  if (!assetId) {
    opFail("E_ASSET_NOT_FOUND", "步骤未指定模板资产");
  }
  const placeholders = stringArray(input.params.replace);
  const values = placeholderValues(input);
  const reset = await clearRevokedProject(input, projectId);

  await input.ctx.rpc.call(RPC.fs.mkdir, {
    ref: ref(projectId, "."),
    recursive: true
  });

  let copied = 0;
  try {
    const result = await input.ctx.rpc.call<{ files: number }>(RPC.fs.copy, {
      from: { root: "asset", assetId, path: "." } as PathRef,
      to: ref(projectId, "."),
      exclude: ["node_modules", ".gamemagic"]
    });
    copied = result.files;
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "E_NOT_FOUND") {
      opFail("E_ASSET_NOT_FOUND", `资产不存在: ${assetId}`);
    }
    throw err;
  }

  const files = await walk(input, projectId, ".", []);
  let replacedFiles = 0;
  for (const file of files) {
    const read = await input.ctx.rpc.call<{ content: string }>(RPC.fs.read, {
      ref: ref(projectId, file)
    });
    if (typeof read.content !== "string") {
      continue;
    }
    let next = read.content;
    for (const placeholder of placeholders) {
      const raw = values[placeholder] ?? "";
      next = next.split(`{{${placeholder}}}`).join(escapeForFile(file, raw));
    }
    if (next !== read.content) {
      await input.ctx.rpc.call(RPC.fs.write, {
        ref: ref(projectId, file),
        content: next
      });
      replacedFiles += 1;
    }
  }

  input.state.asset = { assetId, copied, replacedFiles, reset };
  return { detail: { assetId, files: copied, replacedFiles, placeholders, reset } };
};

export const assetOps: Record<string, OpHandler> = {
  "asset.instantiate": instantiate
};
