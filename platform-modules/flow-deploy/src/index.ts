import type { AuthTcbEnsureResult, ModContext, ProcExecResult, ShipResult } from "gm-protocol";
import { RPC } from "gm-protocol";

const ENV_ID = "meta3d-local-9gacdhjl439cff76";
const SAFE_ID = /^[A-Za-z0-9._-]+$/;
const SAFE_TARGET = /^\/games\/[A-Za-z0-9._-]+\/$/;

export function assertSafeTarget(projectId: string): string {
  const invalid = !SAFE_ID.test(projectId) || projectId === "." || projectId === ".." || projectId.includes("..");
  const target = invalid ? "" : `/games/${projectId}/`;
  if (invalid || !SAFE_TARGET.test(target)) {
    throw new Error("项目 id 不合法，拒绝部署");
  }
  return target;
}

export async function run(ctx: ModContext): Promise<ShipResult> {
  const projectId = ctx.project.id;
  const target = assertSafeTarget(projectId);
  await ctx.append("deploy.started", { target, envId: ENV_ID });

  const auth = await ctx.rpc.call<AuthTcbEnsureResult>(RPC.auth.tcb.ensure, {});
  if (!auth.ok) {
    await ctx.append("deploy.failed", { error: "tcb 未登录", hint: auth.hint ?? "" });
    return { ok: false, url: "", error: "tcb 未登录或缺少凭据", hint: auth.hint };
  }
  if (!auth.entry) {
    await ctx.append("deploy.failed", { error: "未找到 tcb 入口" });
    return {
      ok: false,
      url: "",
      error: "未找到 tcb CLI",
      hint: "请安装 @cloudbase/cli 或设置 GM_TCB_ENTRY"
    };
  }

  const args = [auth.entry, "hosting", "deploy", ".", target, "-e", ENV_ID];
  const result = await ctx.rpc.call<ProcExecResult>(RPC.proc.exec, {
    cmd: "node",
    args,
    cwd: { root: "project", projectId, path: "." },
    timeoutMs: 120000
  });

  if (result.exitCode === 0) {
    const url = `https://${ENV_ID}.tcloudbaseapp.com${target}`;
    await ctx.append("deploy.done", { url });
    await ctx.append("task.done", { url });
    return { ok: true, url };
  }

  const error = (result.stderr || result.stdout || "tcb 部署失败").trim().slice(0, 500);
  await ctx.append("deploy.failed", { error });
  return {
    ok: false,
    url: "",
    error,
    hint: `CloudBase 部署失败。tcb 入口: ${auth.entry}`
  };
}

export function activate(ctx: ModContext): void {
  ctx.log("info", "flow-deploy activated");
}

export function deactivate(): void {
  // no subscriptions to release
}
