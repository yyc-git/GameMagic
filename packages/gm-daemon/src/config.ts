import * as path from "node:path";

export const META_DIR = ".gamemagic";
// 仅用于本地 Vite dev server（默认 5173）跨源访问 daemon；daemon 自己服务的 UI 属同源。
export const DEV_ORIGIN = "http://127.0.0.1:5173";

export function projectsRoot(): string {
  return process.env.GM_PROJECTS_DIR || "D:\\Github\\GameMagic-projects";
}

export function repoRoot(): string {
  return process.env.GM_REPO_ROOT || process.cwd();
}

export function templateDir(): string {
  return path.join(repoRoot(), "templates", "game-scaffold");
}

export function moduleRoots(): string[] {
  return [path.join(repoRoot(), "game-modules"), path.join(repoRoot(), "platform-modules")];
}

export function uiDist(): string {
  return path.join(repoRoot(), "packages", "gm-ui", "dist");
}

export function serverPort(): number {
  return Number(process.env.GM_PORT || 43100);
}
