import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { resolveTcbEntry, TCB_ENTRY_HINT } from "../packages/gm-daemon/src/tcb";

const repo = process.cwd();
const stamp = Date.now();
const projectsRoot = path.join(repo, ".tmp", `verify-flow-${stamp}`);
fs.mkdirSync(projectsRoot, { recursive: true });

const port = 44000 + Math.floor(Math.random() * 1000);
const requirement = "做一个方块跳跃游戏";
const daemonEntry = path.join(repo, "packages", "gm-daemon", "src", "index.ts");

const daemon = spawn(process.execPath, ["--import", "tsx", daemonEntry], {
  cwd: repo,
  env: {
    ...process.env,
    GM_PORT: String(port),
    GM_PROJECTS_DIR: projectsRoot,
    GM_REPO_ROOT: repo,
    GM_DEPLOY_DRY_RUN: "1",
    GM_ARCH: "v01"
  },
  stdio: ["ignore", "pipe", "pipe"]
});

let daemonLog = "";
daemon.stdout.on("data", (chunk) => (daemonLog += chunk.toString()));
daemon.stderr.on("data", (chunk) => (daemonLog += chunk.toString()));

let exited = false;
daemon.on("exit", () => (exited = true));

function killPid(pid?: number): void {
  if (!pid) {
    return;
  }
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
  } else {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // ignore
    }
  }
}

function cleanup(): void {
  killPid(daemon.pid);
}

function fail(message: string): never {
  console.error("FAIL flow: " + message);
  if (daemonLog.trim()) {
    console.error(daemonLog.trim());
  }
  cleanup();
  process.exit(1);
}

const base = `http://127.0.0.1:${port}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForDaemon(): Promise<void> {
  for (let i = 0; i < 120; i += 1) {
    if (exited) {
      fail("daemon exited before becoming ready");
    }
    try {
      const res = await fetch(base + "/api/health");
      if (res.ok) {
        return;
      }
    } catch {
      // not ready yet
    }
    await sleep(150);
  }
  fail("daemon did not become ready");
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method || "GET"} ${url} -> ${res.status} ${text}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

async function main(): Promise<void> {
  const entry = resolveTcbEntry();
  if (!entry) {
    fail(`${TCB_ENTRY_HINT}\n安装指引: npm i -g @cloudbase/cli`);
  }
  const version = spawnSync(process.execPath, [entry, "--version"], {
    encoding: "utf8",
    timeout: 30000,
    windowsHide: true
  });
  if (version.error || version.status !== 0) {
    fail(`tcb --version 冒烟失败: ${version.stderr || version.error?.message || ""}`);
  }
  await waitForDaemon();

  const created = await json<{ id: string }>(base + "/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "demo", requirement })
  });
  const indexPath = path.join(projectsRoot, created.id, "index.html");
  if (!fs.readFileSync(indexPath, "utf8").includes(requirement)) {
    fail("index.html does not contain the requirement text");
  }
  const runResult = await json<{ url: string; pid?: number }>(
    `${base}/api/projects/${encodeURIComponent(created.id)}/run`,
    { method: "POST" }
  );
  const page = await fetch(runResult.url);
  if (page.status !== 200 || !(await page.text()).includes(requirement)) {
    fail("running page does not contain the requirement text");
  }
  const ship = await json<{ ok: boolean; url: string }>(
    `${base}/api/projects/${encodeURIComponent(created.id)}/deploy`,
    { method: "POST" }
  );
  if (!ship.ok || !ship.url) {
    fail("deploy (dry-run) did not return ok + url");
  }
  const undo = await json<{ index: number }>(
    `${base}/api/projects/${encodeURIComponent(created.id)}/undo`,
    { method: "POST" }
  );
  if (typeof undo.index !== "number") {
    fail("undo did not return an index");
  }
  killPid(runResult.pid);
  console.log("PASS flow: create -> run -> deploy(dry) -> undo");
}

main()
  .then(() => {
    cleanup();
    process.exit(0);
  })
  .catch((err) => fail(err instanceof Error ? err.message : String(err)));
