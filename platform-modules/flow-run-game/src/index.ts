import type { ModContext } from "gm-protocol";
import { RPC } from "gm-protocol";

const STEPS = ["start-server", "wait-ready"];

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

export interface RunGameResult {
  url: string;
  pid?: number;
  jobId: string;
}

export async function run(ctx: ModContext): Promise<RunGameResult> {
  const projectId = ctx.project.id;
  await ctx.append("task.started", { flow: "run", steps: STEPS });
  let lastError = "";
  for (let port = 43200; port < 43210; port += 1) {
    const spawned = await ctx.rpc.call<{ jobId: string; pid?: number }>(RPC.proc.spawn, {
      cmd: "node",
      args: ["dist/server.js"],
      cwd: { root: "project", projectId, path: "." },
      env: { PORT: String(port) }
    });
    await ctx.append("step.done", { step: "start-server", port, pid: spawned.pid });
    const url = `http://127.0.0.1:${port}/`;
    if (await waitFor(url, 50)) {
      await ctx.append("step.done", { step: "wait-ready", url });
      await ctx.append("run.started", { url, pid: spawned.pid });
      await ctx.append("task.done", {});
      return { url, pid: spawned.pid, jobId: spawned.jobId };
    }
    lastError = `端口 ${port} 未就绪`;
    try {
      await ctx.rpc.call(RPC.proc.kill, { jobId: spawned.jobId, tree: true });
    } catch {
      // best effort
    }
  }
  await ctx.append("error.run", { flow: "run", message: lastError });
  throw new Error(`没有可用端口: ${lastError}`);
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "flow-run-game activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
