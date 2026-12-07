const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const SAFE_ID = /^[A-Za-z0-9._-]+$/;
const SAFE_TARGET = /^\/games\/[A-Za-z0-9._-]+\/$/;
const TCB_ENTRY_HINT =
  "未找到 tcb CLI，可设置 GM_TCB_ENTRY=<tcb 的 js 入口>（通常是 @cloudbase/cli/bin/tcb.js 或 bin/tcb）";

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function npmGlobalRoots() {
  const roots = [];
  if (process.env.npm_config_prefix) {
    roots.push(path.join(process.env.npm_config_prefix, "node_modules"));
  }
  if (process.platform === "win32" && process.env.APPDATA) {
    roots.push(path.join(process.env.APPDATA, "npm", "node_modules"));
  }
  const execDir = path.dirname(process.execPath);
  roots.push(path.join(execDir, "..", "lib", "node_modules"));
  roots.push(path.join(execDir, "node_modules"));
  return roots;
}

function entryCandidates() {
  const candidates = [];
  for (const root of npmGlobalRoots()) {
    candidates.push(path.join(root, "@cloudbase", "cli", "bin", "tcb.js"));
    candidates.push(path.join(root, "@cloudbase", "cli", "bin", "tcb"));
  }
  for (const base of [process.cwd(), path.join(__dirname, "..", "..")]) {
    candidates.push(path.join(base, "node_modules", "@cloudbase", "cli", "bin", "tcb.js"));
    candidates.push(path.join(base, "node_modules", "@cloudbase", "cli", "bin", "tcb"));
  }
  return candidates;
}

function resolveFromRequire() {
  for (const id of ["@cloudbase/cli/bin/tcb.js", "@cloudbase/cli/bin/tcb"]) {
    try {
      return require.resolve(id);
    } catch {
      // keep probing
    }
  }
  return null;
}

function resolveFromPathShim() {
  const dirs = String(process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const shim = path.join(dir, process.platform === "win32" ? "tcb.cmd" : "tcb");
    if (!isFile(shim)) {
      continue;
    }
    let text = "";
    try {
      text = fs.readFileSync(shim, "utf8");
    } catch {
      continue;
    }
    const match = /node_modules[\\/]@cloudbase[\\/]cli[\\/]bin[\\/]tcb(?:\.js)?/.exec(text);
    if (!match) {
      continue;
    }
    const entry = path.join(dir, match[0]);
    if (isFile(entry)) {
      return entry;
    }
  }
  return null;
}

function resolveTcbEntry() {
  const explicit = process.env.GM_TCB_ENTRY;
  if (explicit) {
    return isFile(explicit) ? path.resolve(explicit) : null;
  }
  for (const candidate of entryCandidates()) {
    if (isFile(candidate)) {
      return candidate;
    }
  }
  const resolved = resolveFromRequire();
  if (resolved) {
    return resolved;
  }
  return resolveFromPathShim();
}

function assertSafeTarget(ctx) {
  const projectId = String(ctx.projectId || "");
  const invalid =
    !SAFE_ID.test(projectId) || projectId === "." || projectId === ".." || projectId.includes("..");
  const target = invalid ? "" : path.posix.join("/games", projectId) + "/";
  if (invalid || !SAFE_TARGET.test(target)) {
    ctx.append("error.deploy", { flow: "deploy", message: "项目 id 不合法，拒绝部署" });
    throw new Error("项目 id 不合法，拒绝部署");
  }
  return target;
}

exports.run = async function run(ctx) {
  const envId = "meta3d-local-9gacdhjl439cff76";
  const target = assertSafeTarget(ctx);
  const args = ["hosting", "deploy", ".", target, "-e", envId];
  const localUrl = pathToFileURL(path.join(ctx.projectDir, "index.html")).href;

  ctx.append("task.started", { flow: "deploy", steps: ["upload", "report"] });

  if (process.env.GM_DEPLOY_DRY_RUN === "1") {
    ctx.append("step.done", { step: "upload", dryRun: true, args });
    ctx.append("task.done", { dryRun: true });
    return { ok: true, url: `https://${envId}.tcloudbaseapp.com${target}`, dryRun: true, args };
  }

  const entry = resolveTcbEntry();
  if (!entry) {
    ctx.append("error.deploy", { flow: "deploy", message: "未找到 tcb CLI" });
    return { ok: false, url: localUrl, error: "未找到 tcb CLI", hint: TCB_ENTRY_HINT };
  }

  const result = spawnSync(process.execPath, [entry, ...args], {
    cwd: ctx.projectDir,
    shell: false,
    encoding: "utf8",
    timeout: 120000,
    windowsHide: true
  });

  if (result.status === 0) {
    const url = `https://${envId}.tcloudbaseapp.com${target}`;
    ctx.append("step.done", { step: "upload", url });
    ctx.append("task.done", { url });
    return { ok: true, url };
  }

  const error = (result.stderr || result.stdout || result.error?.message || "tcb 部署失败").trim();
  ctx.append("error.deploy", { flow: "deploy", message: error });
  return {
    ok: false,
    url: localUrl,
    error,
    hint: `CloudBase 部署失败，已回退到本地静态 URL；请先确认已登录 tcb（tcb login）。tcb 入口: ${entry}`
  };
};

exports.resolveTcbEntry = resolveTcbEntry;
exports.TCB_ENTRY_HINT = TCB_ENTRY_HINT;
