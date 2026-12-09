import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as https from "node:https";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentSource, AgentStatus, SysAgentProvisionResult } from "gm-protocol";

/**
 * D30 agent distribution: V0.2 ships the probe + version gate + downloader
 * skeleton. It never overwrites a hermes the user already configured.
 */

export const MIN_HERMES_VERSION = "0.20.0";
export const AGENT_DIRNAME = "agent";
export const AGENT_HOME_DIRNAME = ".agent-home";
const DEFAULT_AGENT_SIZE = 101_711_872;
const PLACEHOLDER_URL = "https://example.invalid/gamemagic-agent-pending-release.zip";

export function repoRoot(): string {
  return process.env.GM_REPO_ROOT || process.cwd();
}

export function agentInstallDir(): string {
  return path.join(repoRoot(), AGENT_DIRNAME);
}

/** Isolated HERMES_HOME used only when the bundled agent runs. */
export function agentHomeDir(): string {
  return path.join(repoRoot(), AGENT_HOME_DIRNAME);
}

function isFile(target: string): boolean {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function parseVersion(value: string): [number, number, number] {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(String(value || ""));
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
}

export function versionAtLeast(version: string, min = MIN_HERMES_VERSION): boolean {
  const a = parseVersion(version);
  const b = parseVersion(min);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] > b[i];
    }
  }
  return true;
}

function pathHermes(): string | null {
  const dirs = String(process.env.PATH || "")
    .split(path.delimiter)
    .filter(Boolean);
  const names =
    process.platform === "win32"
      ? ["hermes.exe", "hermes.cmd", "hermes.bat", "hermes"]
      : ["hermes"];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function localHermes(): string | null {
  const candidates = [
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "hermes", "bin", "hermes.exe") : "",
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, ".local", "bin", "hermes") : "",
    process.env.APPDATA ? path.join(process.env.APPDATA, "hermes", "bin", "hermes.exe") : ""
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (isFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

function repoHermes(): string | null {
  const base = agentInstallDir();
  const candidates = [
    path.join(base, "hermes.exe"),
    path.join(base, "hermes"),
    path.join(base, "bin", "hermes.exe"),
    path.join(base, "bin", "hermes"),
    path.join(base, "hermes.cmd")
  ];
  for (const candidate of candidates) {
    if (isFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

interface Probe {
  entry: string;
  source: AgentSource;
}

/** Probe order: GM_HERMES_ENTRY → PATH → local install → <repo>/agent/. */
export function probeAgentEntry(): Probe | null {
  const candidates: Probe[] = [
    { entry: process.env.GM_HERMES_ENTRY || "", source: "env" },
    { entry: pathHermes() || "", source: "path" },
    { entry: localHermes() || "", source: "system" },
    { entry: repoHermes() || "", source: "repo" }
  ];
  for (const candidate of candidates) {
    if (candidate.entry && isFile(candidate.entry)) {
      // Any user-installed hermes is reported as "system"; only the bundled
      // copy under <repo>/agent/ is "repo".
      const source: AgentSource = candidate.source === "repo" ? "repo" : "system";
      return { entry: candidate.entry, source };
    }
  }
  return null;
}

interface Command {
  cmd: string;
  args: string[];
  shell: boolean;
}

export function agentCommand(entry: string, extra: string[] = []): Command {
  if (/\.(c|m)?js$|\.ts$/.test(entry)) {
    return { cmd: process.execPath, args: [entry, ...extra], shell: false };
  }
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(entry)) {
    return { cmd: entry, args: extra, shell: true };
  }
  return { cmd: entry, args: extra, shell: false };
}

const FORBIDDEN_CHILD_ENV = /(SECRET|KEY|TOKEN|CREDENTIAL|PASSWORD)/i;

/** Minimal credential strip for probes spawned outside the daemon package. */
function sanitizedChildEnv(): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || FORBIDDEN_CHILD_ENV.test(key)) {
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function readAgentVersion(entry: string): string {
  const command = agentCommand(entry, ["--version"]);
  const result = spawnSync(command.cmd, command.args, {
    env: sanitizedChildEnv(),
    encoding: "utf8",
    timeout: 8000,
    windowsHide: true,
    shell: command.shell
  });
  if (result.error || result.status !== 0) {
    return "";
  }
  const output = `${result.stdout || ""}${result.stderr || ""}`.trim();
  const match = /(\d+\.\d+\.\d+)/.exec(output);
  return match ? match[1] : output.split(/\r?\n/)[0] || "";
}

/**
 * A real probe: found + version >= min → available. A found-but-too-old binary
 * stays "found" for diagnostics but is reported as unavailable.
 */
export function detectAgent(): AgentStatus {
  const probe = probeAgentEntry();
  if (!probe) {
    return {
      available: false,
      source: "missing",
      version: "",
      needDownload: true,
      minVersion: MIN_HERMES_VERSION
    };
  }
  const version = readAgentVersion(probe.entry);
  const available = Boolean(version) && versionAtLeast(version);
  return {
    available,
    source: probe.source,
    version,
    entry: probe.entry,
    needDownload: !available,
    minVersion: MIN_HERMES_VERSION,
    hermesHome: probe.source === "repo" ? agentHomeDir() : undefined
  };
}

export function isBundledAgent(entry: string): boolean {
  const base = path.resolve(agentInstallDir());
  const target = path.resolve(entry);
  const rel = path.relative(base, target);
  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
}

export function provisionDescriptor(): SysAgentProvisionResult {
  const status = detectAgent();
  const descriptor: SysAgentProvisionResult = {
    needDownload: !status.available,
    sizeBytes: Number(process.env.GM_AGENT_SIZE || DEFAULT_AGENT_SIZE),
    url: process.env.GM_AGENT_URL || PLACEHOLDER_URL,
    hint:
      "正式 agent 下载源待发布；设置 GM_AGENT_URL 指向自建源即可启用。安装到 <repo>/agent/，" +
      "运行时使用隔离的 HERMES_HOME=<repo>/.agent-home/，绝不写用户目录。",
    minVersion: MIN_HERMES_VERSION
  };
  if (status.available) {
    descriptor.hint = `已检测到 hermes ${status.version}（${status.source}），无需下载。`;
    descriptor.installed = status.source === "repo";
    descriptor.sha256 = process.env.GM_AGENT_SHA256 || undefined;
  }
  return descriptor;
}

function request(url: string, redirects = 5): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https:") ? https : http;
    const req = client.get(url, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
        res.resume();
        resolve(request(new URL(res.headers.location, url).toString(), redirects - 1));
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error(`下载失败: HTTP ${status}`));
        return;
      }
      resolve(res);
    });
    req.on("error", reject);
    req.setTimeout(30000, () => req.destroy(new Error("下载超时")));
  });
}

export async function downloadToFile(url: string, target: string): Promise<string> {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const res = await request(url);
  const hash = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(target);
    res.on("data", (chunk: Buffer) => hash.update(chunk));
    res.pipe(out);
    out.on("finish", () => resolve());
    out.on("error", reject);
    res.on("error", reject);
  });
  return hash.digest("hex");
}

function extractArchive(archive: string, destination: string): void {
  fs.mkdirSync(destination, { recursive: true });
  if (/\.zip$/i.test(archive)) {
    if (process.platform === "win32") {
      // N8: never build a PowerShell command-string. Write a tiny script and
      // pass the archive/destination as a real argument array (`-File`), so
      // paths with quotes or metacharacters stay literal.
      const script = path.join(agentTempDir(), "expand-archive.ps1");
      fs.writeFileSync(
        script,
        [
          "param([string]$Archive, [string]$Destination)",
          "Expand-Archive -LiteralPath $Archive -DestinationPath $Destination -Force"
        ].join("\n"),
        "utf8"
      );
      try {
        const result = spawnSync(
          "powershell",
          ["-NoProfile", "-NonInteractive", "-File", script, archive, destination],
          { windowsHide: true, encoding: "utf8", shell: false, env: sanitizedChildEnv() }
        );
        if (result.status !== 0) {
          throw new Error(`解压失败: ${result.stderr || result.status}`);
        }
      } finally {
        fs.rmSync(script, { force: true });
      }
      return;
    }
    throw new Error("非 Windows 平台的 zip 解压待实现（V0.3）");
  }
  if (/\.(tar\.gz|tgz)$/i.test(archive)) {
    const result = spawnSync("tar", ["-xzf", archive, "-C", destination], {
      windowsHide: true,
      encoding: "utf8",
      env: sanitizedChildEnv()
    });
    if (result.status !== 0) {
      throw new Error(`解压失败: ${result.stderr || result.status}`);
    }
    return;
  }
  throw new Error(`未知压缩格式: ${archive}`);
}

/**
 * Downloader skeleton: download → sha256 verify → extract into <repo>/agent/.
 * The actual public release URL is intentionally unset in V0.2.
 */
export async function provisionFrom(
  url = process.env.GM_AGENT_URL || PLACEHOLDER_URL,
  expectedSha256 = process.env.GM_AGENT_SHA256 || ""
): Promise<{ installed: boolean; dir: string; sha256: string }> {
  if (!/^[a-f0-9]{64}$/i.test(expectedSha256)) {
    throw new Error("拒绝下载：必须提供合法的 sha256（GM_AGENT_SHA256）");
  }
  const dir = agentInstallDir();
  const archive = path.join(dir, `.download-${Date.now()}${path.extname(new URL(url).pathname)}`);
  const sha256 = await downloadToFile(url, archive);
  if (sha256.toLowerCase() !== expectedSha256.toLowerCase()) {
    fs.rmSync(archive, { force: true });
    throw new Error(`sha256 校验失败: 期望 ${expectedSha256}, 实际 ${sha256}`);
  }
  extractArchive(archive, dir);
  fs.rmSync(archive, { force: true });
  return { installed: true, dir, sha256 };
}

/** Env passed to the bundled agent so it never touches the user's hermes home. */
export function withIsolatedHome(env: NodeJS.ProcessEnv, entry: string): NodeJS.ProcessEnv {
  if (isBundledAgent(entry)) {
    const home = agentHomeDir();
    fs.mkdirSync(home, { recursive: true });
    return { ...env, HERMES_HOME: home };
  }
  return env;
}

export function agentTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "gm-agent-"));
}
