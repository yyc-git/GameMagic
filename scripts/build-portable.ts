import { buildSync } from "esbuild";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * D22/D23 green portable skeleton.
 * Produces dist-portable/{gamemagic.exe,runtime/node.exe,app/daemon.js,ui/}.
 * No installer, no Electron: just a bundled app plus a reusable node runtime.
 */

const repo = process.cwd();
const out = path.join(repo, "dist-portable");
const runtimeDir = path.join(out, "runtime");
const appDir = path.join(out, "app");
const uiDir = path.join(out, "ui");

function copyTree(src: string, dst: string): void {
  if (!fs.existsSync(src)) {
    return;
  }
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyTree(from, to);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}

function ensureUi(): void {
  const built = path.join(repo, "packages", "gm-ui", "dist");
  if (!fs.existsSync(path.join(built, "index.html"))) {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", path.join(repo, "packages", "gm-ui", "build.ts")],
      { cwd: repo, stdio: "inherit", windowsHide: true }
    );
    if (result.status !== 0) {
      throw new Error("gm-ui 构建失败");
    }
  }
  copyTree(built, uiDir);
}

function main(): void {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(uiDir, { recursive: true });

  const nodeExe = process.execPath;
  fs.copyFileSync(nodeExe, path.join(runtimeDir, "node.exe"));
  // Launcher skeleton: the same node runtime. A real GUI wrapper is V0.3.
  fs.copyFileSync(nodeExe, path.join(out, "gamemagic.exe"));

  buildSync({
    entryPoints: [path.join(repo, "packages", "gm-daemon", "src", "index.ts")],
    outfile: path.join(appDir, "daemon.js"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["@playwright/test", "typescript", "typescript/*"],
    logLevel: "info"
  });
  fs.writeFileSync(
    path.join(appDir, "package.json"),
    JSON.stringify({ name: "gamemagic-app", private: true, type: "commonjs" }, null, 2),
    "utf8"
  );

  ensureUi();

  fs.writeFileSync(
    path.join(out, "start.cmd"),
    '@echo off\r\n"%~dp0runtime\\node.exe" "%~dp0app\\daemon.js" %*\r\n',
    "utf8"
  );

  const check = spawnSync(
    path.join(runtimeDir, "node.exe"),
    [path.join(appDir, "daemon.js"), "--version"],
    { encoding: "utf8", windowsHide: true, timeout: 30000 }
  );
  if (check.status !== 0) {
    console.error(check.stdout, check.stderr);
    throw new Error("便携版自检失败: daemon.js --version 无法启动");
  }
  console.log(`[build-portable] 自检通过: ${(check.stdout || "").trim()}`);
  console.log(`[build-portable] 输出目录: ${out}`);
}

main();
