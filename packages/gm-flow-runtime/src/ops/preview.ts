import type { PathRef } from "gm-protocol";
import { RPC } from "gm-protocol";
import type { OpContext, OpHandler, OpResult } from "../executor";
import { opFail, stringValue } from "./util";

const PREVIEW_SCRIPT = `"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(process.cwd(), process.argv[2] || ".");
const port = Number(process.env.PORT);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/plain; charset=utf-8"
};
const server = http.createServer((req, res) => {
  // The platform UI probes this preview from the browser on a different port
  // (cross-origin), so every response needs CORS. Same as the scaffold server.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  const url = new URL(req.url || "/", "http://127.0.0.1");
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const target = path.resolve(root, "." + rel);
  if (target !== root && !target.startsWith(root + path.sep)) {
    res.statusCode = 403;
    res.end("forbidden");
    return;
  }
  fs.readFile(target, (err, buf) => {
    if (err) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    res.setHeader("content-type", types[path.extname(target)] || "application/octet-stream");
    res.end(buf);
  });
});
server.listen(port, "127.0.0.1");
`;

const PREVIEW_RANGE = [43220, 43229] as const;

function ref(projectId: string, path: string): PathRef {
  return { root: "project", projectId, path };
}

async function waitFor(url: string, attempts: number): Promise<boolean> {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return true;
      }
    } catch {
      // not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

export async function stopPreview(ctx: OpContext["ctx"], state: Record<string, unknown>): Promise<void> {
  const preview = state.preview as { jobId?: string } | undefined;
  if (!preview?.jobId) {
    return;
  }
  state.preview = undefined;
  try {
    await ctx.rpc.call(RPC.proc.kill, { jobId: preview.jobId, tree: true });
  } catch {
    // best effort
  }
}

const start: OpHandler = async (input): Promise<OpResult> => {
  const runId = stringValue(input.state.runId);
  if (!runId) {
    opFail("E_NOT_FOUND", "没有可预览的改动副本");
  }
  const projectId = input.ctx.project.id;
  const scriptRel = ".gamemagic/preview/server.cjs";
  await input.ctx.rpc.call(RPC.fs.write, {
    ref: ref(projectId, scriptRel),
    content: PREVIEW_SCRIPT
  });

  let lastError = "";
  for (let port = PREVIEW_RANGE[0]; port <= PREVIEW_RANGE[1]; port += 1) {
    const spawned = await input.ctx.rpc.call<{ jobId: string; pid?: number }>(
      RPC.proc.spawn,
      {
        cmd: "node",
        args: [scriptRel, `.gamemagic/work/${runId}`],
        cwd: ref(projectId, "."),
        env: { PORT: String(port) }
      }
    );
    const url = `http://127.0.0.1:${port}/`;
    if (await waitFor(url, 30)) {
      input.state.preview = { jobId: spawned.jobId, pid: spawned.pid, url, port };
      input.registerCleanup(() => stopPreview(input.ctx, input.state));
      return { detail: { url, pid: spawned.pid, jobId: spawned.jobId } };
    }
    lastError = `端口 ${port} 未就绪`;
    try {
      await input.ctx.rpc.call(RPC.proc.kill, { jobId: spawned.jobId, tree: true });
    } catch {
      // try the next port
    }
  }
  opFail("E_NOT_READY", `预览启动失败: ${lastError}`);
};

export const previewOps: Record<string, OpHandler> = {
  "preview.start": start
};

export function previewUrl(state: Record<string, unknown>): string | undefined {
  const preview = state.preview as { url?: string } | undefined;
  return typeof preview?.url === "string" ? preview.url : undefined;
}
