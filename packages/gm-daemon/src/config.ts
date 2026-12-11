import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export const META_DIR = ".gamemagic";
// Single source of truth for the daemon version reported by both /api/health
// and sys.health (audit #18).
export const DAEMON_VERSION = "0.2.0";
// 仅用于本地 Vite dev server（默认 5173）跨源访问 daemon；daemon 自己服务的 UI 属同源。
export const DEV_ORIGIN = "http://127.0.0.1:5173";

export function projectsRoot(): string {
  return process.env.GM_PROJECTS_DIR || "D:\\Github\\GameMagic-projects";
}

export function repoRoot(): string {
  return process.env.GM_REPO_ROOT || process.cwd();
}

export function templateDir(): string {
  // Transitional: the template now lives in the asset library. `root:"template"`
  // stays as an alias until callers move to `root:"asset"`.
  return path.join(repoRoot(), "asset-lib", "template", "game-scaffold", "files");
}

export function moduleRoots(): string[] {
  return [path.join(repoRoot(), "game-modules"), path.join(repoRoot(), "platform-modules")];
}

export function uiDist(): string {
  // Portable layout: dist-portable/ui next to app/daemon.js.
  const portable = path.join(repoRoot(), "ui");
  if (fs.existsSync(path.join(portable, "index.html"))) {
    return portable;
  }
  return path.join(repoRoot(), "packages", "gm-ui", "dist");
}

export function serverPort(): number {
  return Number(process.env.GM_PORT || 43100);
}

export type Arch = "v01" | "v02";

export function arch(): Arch {
  return process.env.GM_ARCH === "v01" ? "v01" : "v02";
}

export function workRoot(projectId: string): string {
  return path.join(projectsRoot(), projectId, META_DIR, "work");
}

export function tokenFile(): string {
  return path.join(repoRoot(), META_DIR, "runtime", "token");
}

/**
 * N3: the agent-facing MCP token is a distinct secret from the UI token so a
 * leaked MCP token cannot be replayed against the full-capability `/api/rpc`.
 */
export function mcpTokenFile(): string {
  return path.join(repoRoot(), META_DIR, "runtime", "token.mcp");
}

function firstExisting(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Hermes writes its sqlite state to different locations depending on install
 * method / platform. Resolve the first existing candidate.
 */
export function hermesDbPath(): string {
  const home = os.homedir();
  const candidates = [
    process.env.GM_HERMES_DB,
    process.env.HERMES_HOME ? path.join(process.env.HERMES_HOME, "state.db") : "",
    path.join(home, ".hermes", "state.db"),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "hermes", "state.db") : "",
    process.env.APPDATA ? path.join(process.env.APPDATA, "hermes", "state.db") : ""
  ].filter((item): item is string => Boolean(item));
  return firstExisting(candidates) ?? candidates[1] ?? path.join(home, ".hermes", "state.db");
}

export function teoCredentialsPath(): string {
  if (process.env.GM_TEO_CREDENTIALS) {
    return process.env.GM_TEO_CREDENTIALS;
  }
  return path.join(os.homedir(), ".teo-credentials.json");
}
