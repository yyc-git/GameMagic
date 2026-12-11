import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { makeRpcClient, RPC, type ModContext } from "gm-protocol";
import { runModule } from "../packages/gm-flow-runtime/src/index";
import { loadPlatformRegistry } from "../packages/gm-daemon/src/platform-registry";
import { ensureToken } from "../packages/gm-daemon/src/token";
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
    GM_ARCH: "v01"
  },
  stdio: ["ignore", "pipe", "pipe"]
});

let daemonLog = "";
daemon.stdout.on("data", (chunk) => (daemonLog += chunk.toString()));
daemon.stderr.on("data", (chunk) => (daemonLog += chunk.toString()));

let exited = false;
daemon.on("exit", () => (exited = true));
let runPid: number | undefined;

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
  killPid(runPid);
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

async function rpc<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(base + "/api/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-GM-Token": ensureToken() },
    body: JSON.stringify({ v: 1, id: "verify-flow", modId: "verify-flow", method, params })
  });
  const text = await res.text();
  let payload: { ok?: boolean; result?: T; error?: { code?: string; message?: string } };
  try {
    payload = JSON.parse(text) as typeof payload;
  } catch {
    throw new Error(`${method} -> ${res.status} ${text}`);
  }
  if (!res.ok || !payload.ok) {
    throw new Error(
      `${method} -> ${res.status} ${payload.error?.code ?? ""} ${payload.error?.message ?? text}`
    );
  }
  return payload.result as T;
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
  runPid = runResult.pid;
  const page = await fetch(runResult.url);
  if (page.status !== 200 || !(await page.text()).includes(requirement)) {
    fail("running page does not contain the requirement text");
  }
  await rpc(RPC.state.advance, { projectId: created.id });
  const undo = await json<{ index: number }>(
    `${base}/api/projects/${encodeURIComponent(created.id)}/undo`,
    { method: "POST" }
  );
  if (typeof undo.index !== "number") {
    fail("undo did not return an index");
  }
  killPid(runPid);
  runPid = undefined;

  await runPlatformProjectSmoke();

  console.log("PASS flow: create -> run -> undo; platform.project 4 steps; no placeholders");
}

/**
 * v0.2c: `platform.project` must run validate -> instantiate -> verifyScaffold
 * -> commit and leave no `{{PROJECT_NAME}}` / `{{REQUIREMENT}}` in index.html
 * (the online evidence for bug2).
 */
async function runPlatformProjectSmoke(): Promise<void> {
  const projectId = "flow-v02";
  const projectRequirement = "做一个方块跳跃游戏 v02";
  const rpcClient = makeRpcClient((method, params) =>
    rpc(method, (params as Record<string, unknown>) ?? {})
  );
  const ctx: ModContext = {
    modId: "verify-flow",
    protocolVersion: "0.2.0",
    project: { id: projectId, name: projectId, requirement: projectRequirement },
    rpc: rpcClient,
    events: {
      list: () => rpc(RPC.state.eventsList, { projectId }),
      subscribe: () => () => undefined
    },
    ui: { mount: () => undefined, toast: () => undefined },
    append: (type, payload = {}) =>
      rpc(RPC.state.eventsAppend, { projectId, type, payload }),
    log: () => undefined
  };

  const load = loadPlatformRegistry();
  const record = load.definitions.get("platform-project");
  if (!record) {
    fail("platform-project definition not found");
  }
  const result = await runModule(record.definition, ctx, {
    name: projectId,
    requirement: projectRequirement
  });
  if (!result.ok) {
    fail(
      `platform.project failed at ${result.failedStep ?? "?"}: ${
        result.error?.code ?? ""
      } ${result.error?.message ?? ""}`
    );
  }
  const expected = ["validate-input", "instantiate-template", "verify-scaffold", "commit"];
  const done = result.steps.filter((step) => step.status === "done").map((step) => step.stepId);
  if (done.join(",") !== expected.join(",")) {
    fail(`platform.project steps are [${done.join(", ")}], expected [${expected.join(", ")}]`);
  }

  const html = fs.readFileSync(path.join(projectsRoot, projectId, "index.html"), "utf8");
  if (html.includes("{{PROJECT_NAME}}") || html.includes("{{REQUIREMENT}}")) {
    fail("platform.project index.html still contains placeholders (bug2)");
  }
  if (!html.includes(projectRequirement)) {
    fail("platform.project index.html does not contain the requirement text");
  }
}

main()
  .then(() => {
    cleanup();
    process.exit(0);
  })
  .catch((err) => fail(err instanceof Error ? err.message : String(err)));
