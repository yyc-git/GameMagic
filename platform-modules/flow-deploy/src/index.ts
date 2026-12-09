import type { AuthTcbEnsureResult, ModContext, ProcExecResult, ShipResult } from "gm-protocol";
import { RPC } from "gm-protocol";

const ENV_ID = "meta3d-local-9gacdhjl439cff76";
const SAFE_ID = /^[A-Za-z0-9._-]+$/;
const SAFE_TARGET = /^\/games\/[A-Za-z0-9._-]+\/$/;

/**
 * 项目 id -> 部署路径 slug。
 *
 * 背景：项目 id 允许中文（用户用中文名建项目是正常需求，见 core.ts toProjectId），
 * 但静态托管路径必须是 ASCII —— 否则中文会被 URL 编码，链接难看不稳，
 * 且 SAFE_TARGET 也挡不住路径穿越的各种编码绕过。
 *
 * 规则：
 *  1. 有足够的 ASCII 片段（>=3）就用它（如 project-1796xxx 原样保留）
 *  2. 纯中文/ASCII 太短 -> 用稳定哈希 `p-<6位>`，同一 id 永远得到同一 slug
 *
 * 只影响部署路径，项目 id 与本地目录名都不变。
 */
export function slugifyProjectId(projectId: string): string {
  const ascii = String(projectId || "").replace(/[^A-Za-z0-9._-]/g, "");
  if (ascii.replace(/[._-]/g, "").length >= 3) {
    return ascii.replace(/^[._-]+|[._-]+$/g, "");
  }
  // FNV-1a 32bit：稳定、无依赖、分布够用
  let h = 0x811c9dc5;
  for (let i = 0; i < projectId.length; i += 1) {
    h ^= projectId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `p-${h.toString(16).padStart(8, "0")}`;
}

export function assertSafeTarget(projectId: string): string {
  // 原始 id 的白名单：字母数字 + 中文 + . _ -
  // 中文是合法项目名（要允许），但 & 空格 / \ : 等属于 shell 元字符与路径分隔符（必须拒绝，
  // 不能"清洗后放行" —— 清洗会把 "a&mkdir X &" 变成合法 slug，等于放过了注入尝试）。
  const RAW_ALLOWED = /^[A-Za-z0-9._\u4e00-\u9fa5-]+$/;
  const rawInvalid =
    !projectId ||
    !RAW_ALLOWED.test(projectId) ||
    /[\u0000-\u001f]/.test(projectId) ||
    projectId === "." ||
    projectId === ".." ||
    projectId.includes("..") ||
    /[/\\:]/.test(projectId);
  if (rawInvalid) {
    throw new Error("项目 id 不合法，拒绝部署");
  }
  const slug = slugifyProjectId(projectId);
  const target = `/games/${slug}/`;
  if (!SAFE_ID.test(slug) || !SAFE_TARGET.test(target)) {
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
