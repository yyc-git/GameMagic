import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { AuthTcbEnsureResult, AuthTcbStatusResult } from "gm-protocol";
import { teoCredentialsPath } from "./config";
import { assertSpawnEnv, sanitizeChildEnv } from "./env";

const TCB_ENTRY_HINT =
  "未找到 tcb CLI，可设置 GM_TCB_ENTRY=<tcb 的 js 入口>（通常是 @cloudbase/cli/bin/tcb.js 或 bin/tcb）";
const API_KEY_ID_LENGTH = 36;
const API_KEY_LENGTH = 32;
const CACHE_TTL_MS = 30 * 60 * 1000;

function isFile(target: string): boolean {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function npmGlobalRoots(): string[] {
  const roots: string[] = [];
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

function entryCandidates(): string[] {
  const candidates: string[] = [];
  for (const root of npmGlobalRoots()) {
    candidates.push(path.join(root, "@cloudbase", "cli", "bin", "tcb.js"));
    candidates.push(path.join(root, "@cloudbase", "cli", "bin", "tcb"));
  }
  for (const base of [process.cwd(), process.env.GM_REPO_ROOT || process.cwd()]) {
    candidates.push(path.join(base, "node_modules", "@cloudbase", "cli", "bin", "tcb.js"));
    candidates.push(path.join(base, "node_modules", "@cloudbase", "cli", "bin", "tcb"));
  }
  return candidates;
}

function resolveFromRequire(): string | null {
  for (const id of ["@cloudbase/cli/bin/tcb.js", "@cloudbase/cli/bin/tcb"]) {
    try {
      return require.resolve(id);
    } catch {
      // keep probing
    }
  }
  return null;
}

function resolveFromPathShim(): string | null {
  const dirs = String(process.env.PATH || "")
    .split(path.delimiter)
    .filter(Boolean);
  for (const dir of dirs) {
    for (const shimName of ["tcb.cmd", "tcb", "tcb.ps1"]) {
      const shim = path.join(dir, shimName);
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
  }
  return null;
}

export function resolveTcbEntry(): string | null {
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

export function redactArgs(args: string[], secrets: string[] = []): string[] {
  const redacted: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const current = args[i];
    if (current === "--apiKey" || current === "--apiKeyId") {
      redacted.push(current);
      redacted.push("***");
      i += 1;
      continue;
    }
    let value = current;
    for (const secret of secrets) {
      if (secret && value.includes(secret)) {
        value = value.split(secret).join("***");
      }
    }
    redacted.push(value);
  }
  return redacted;
}

function redactText(text: string, secrets: string[]): string {
  let value = text;
  for (const secret of secrets) {
    if (secret) {
      value = value.split(secret).join("***");
    }
  }
  return value;
}

function runTcb(entry: string, args: string[], timeoutMs = 30000) {
  return spawnSync(process.execPath, [entry, ...args], {
    encoding: "utf8",
    timeout: timeoutMs,
    windowsHide: true,
    shell: false,
    // N2: credentials travel via CLI args, so the CLI never needs the daemon's
    // full environment (which may contain GM_TCB_* / GM_TEO_* secrets).
    env: assertSpawnEnv(sanitizeChildEnv())
  });
}

export function tcbStatus(): AuthTcbStatusResult {
  const entry = resolveTcbEntry();
  if (!entry) {
    return { loggedIn: false, available: false, detail: TCB_ENTRY_HINT };
  }
  if (process.env.GM_TCB_FORCE_LOGGED_IN === "1") {
    return { loggedIn: true, available: true, entry, detail: "forced" };
  }
  if (process.env.GM_TCB_FORCE_LOGGED_IN === "0") {
    return { loggedIn: false, available: true, entry, detail: "forced" };
  }
  const result = runTcb(entry, ["env", "list"], 12000);
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  const loggedIn =
    !result.error &&
    result.status === 0 &&
    !/No valid identity|not logged in|未登录|请先登录/i.test(output);
  return {
    loggedIn,
    available: true,
    entry,
    detail: loggedIn ? "ok" : redactText(output.trim().slice(0, 300), [])
  };
}

interface Credentials {
  source: "env" | "file";
  id: string;
  key: string;
}

interface CredentialRead {
  credentials?: Credentials;
  hint?: string;
}

function readCredentials(): CredentialRead {
  const envId = process.env.GM_TCB_API_KEY_ID;
  const envKey = process.env.GM_TCB_API_KEY;
  const file = teoCredentialsPath();
  if (envId && envKey) {
    if (envId.length !== API_KEY_ID_LENGTH) {
      return {
        hint: `环境变量 GM_TCB_API_KEY_ID 长度不符合预期（期望 ${API_KEY_ID_LENGTH}，实际 ${envId.length}）`
      };
    }
    if (envKey.length !== API_KEY_LENGTH) {
      return {
        hint: `环境变量 GM_TCB_API_KEY 长度不符合预期（期望 ${API_KEY_LENGTH}，实际 ${envKey.length}）`
      };
    }
    return { credentials: { source: "env", id: envId, key: envKey } };
  }

  if (!fs.existsSync(file)) {
    return {
      hint:
        `未找到 tcb 登录态，也未找到凭据文件: ${file}。` +
        `可设置环境变量 GM_TCB_API_KEY_ID / GM_TCB_API_KEY，或把 secretId/secretKey 写入 ${file}。`
    };
  }
  let parsed: { secretId?: unknown; secretKey?: unknown };
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
      secretId?: unknown;
      secretKey?: unknown;
    };
  } catch {
    return { hint: `凭据文件不是合法 JSON: ${file}` };
  }
  const id = typeof parsed.secretId === "string" ? parsed.secretId : "";
  const key = typeof parsed.secretKey === "string" ? parsed.secretKey : "";
  if (!id || !key) {
    return { hint: `凭据文件缺少 secretId 或 secretKey: ${file}` };
  }
  if (id.length !== API_KEY_ID_LENGTH) {
    return {
      hint: `secretId 长度不符合预期（期望 ${API_KEY_ID_LENGTH}，实际 ${id.length}）；文件: ${file}`
    };
  }
  if (key.length !== API_KEY_LENGTH) {
    return {
      hint: `secretKey 长度不符合预期（期望 ${API_KEY_LENGTH}，实际 ${key.length}）；文件: ${file}`
    };
  }
  return { credentials: { source: "file", id, key } };
}

let cache: { at: number; method: "existing" | "apikey"; entry: string } | null = null;
let inflight: Promise<AuthTcbEnsureResult> | null = null;

function cacheValid(): boolean {
  return Boolean(cache && Date.now() - cache.at < CACHE_TTL_MS);
}

async function doEnsure(force: boolean): Promise<AuthTcbEnsureResult> {
  const entry = resolveTcbEntry();
  if (!entry) {
    return { ok: false, method: "none", hint: TCB_ENTRY_HINT };
  }
  if (!force && cacheValid() && cache) {
    return { ok: true, method: cache.method, entry: cache.entry };
  }
  const status = tcbStatus();
  if (status.loggedIn) {
    cache = { at: Date.now(), method: "existing", entry };
    return { ok: true, method: "existing", entry };
  }

  const read = readCredentials();
  if (!read.credentials) {
    return { ok: false, method: "none", hint: read.hint, entry };
  }

  const { id, key } = read.credentials;
  const args = ["login", "-k", "--apiKeyId", id, "--apiKey", key];
  const safeArgs = redactArgs(args, [key]);
  const result = runTcb(entry, args, 60000);
  if (result.error || result.status !== 0) {
    const detail = redactText(
      (result.stderr || result.stdout || result.error?.message || "tcb login 失败").trim(),
      [key, id]
    ).slice(0, 400);
    return {
      ok: false,
      method: "none",
      hint: `tcb 自动登录失败（命令: node <tcb> ${safeArgs.join(" ")}）：${detail}`,
      entry
    };
  }
  cache = { at: Date.now(), method: "apikey", entry };
  return { ok: true, method: "apikey", entry };
}

export function tcbEnsure(params: { force?: boolean } = {}): Promise<AuthTcbEnsureResult> {
  if (inflight) {
    return inflight;
  }
  inflight = doEnsure(Boolean(params.force)).finally(() => {
    inflight = null;
  });
  return inflight;
}

export function resetTcbCacheForTests(): void {
  cache = null;
  inflight = null;
}

export { TCB_ENTRY_HINT };
