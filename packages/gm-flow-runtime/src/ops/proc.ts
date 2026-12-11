import type { PathRef } from "gm-protocol";
import { RPC } from "gm-protocol";
import type { OpContext, OpHandler, OpResult } from "../executor";
import { numberValue, opFail, stringArray, stringValue } from "./util";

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

function portsFor(input: OpContext): number[] {
  const explicit = numberValue(input.invocation.port);
  if (explicit !== undefined) {
    return [explicit];
  }
  const range = Array.isArray(input.params.portRange) ? input.params.portRange : [];
  const start = numberValue(range[0]);
  const end = numberValue(range[1]);
  if (start !== undefined && end !== undefined) {
    const out: number[] = [];
    for (let port = start; port <= end; port += 1) {
      out.push(port);
    }
    return out;
  }
  return [43200];
}

const launch: OpHandler = async (input): Promise<OpResult> => {
  const projectId = input.ctx.project.id;
  const cmd = stringValue(input.params.cmd) ?? "node";
  const args = stringArray(input.params.args);
  let lastError = "";

  for (const port of portsFor(input)) {
    const spawned = await input.ctx.rpc.call<{ jobId: string; pid?: number }>(
      RPC.proc.spawn,
      {
        cmd,
        args,
        cwd: ref(projectId, "."),
        env: { PORT: String(port) }
      }
    );
    const url = `http://127.0.0.1:${port}/`;
    if (await waitFor(url, 40)) {
      input.state.run = { url, jobId: spawned.jobId, pid: spawned.pid, port };
      return { detail: { url, pid: spawned.pid, jobId: spawned.jobId, port } };
    }
    lastError = `端口 ${port} 未就绪`;
    try {
      await input.ctx.rpc.call(RPC.proc.kill, { jobId: spawned.jobId, tree: true });
    } catch {
      // try the next port
    }
  }
  opFail("E_NOT_READY", `启动失败: ${lastError}`);
};

export const procOps: Record<string, OpHandler> = {
  "proc.launch": launch
};

export function runUrl(state: Record<string, unknown>, input: OpContext): string | undefined {
  const run = state.run as { url?: string } | undefined;
  if (typeof run?.url === "string") {
    return run.url;
  }
  return stringValue(input.invocation.url);
}
