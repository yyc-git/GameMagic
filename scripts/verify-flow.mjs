import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as path from "node:path";

const require = createRequire(import.meta.url);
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
    GM_DEPLOY_DRY_RUN: "1"
  },
  stdio: ["ignore", "pipe", "pipe"]
});

let daemonLog = "";
daemon.stdout.on("data", (chunk) => {
  daemonLog += chunk.toString();
});
daemon.stderr.on("data", (chunk) => {
  daemonLog += chunk.toString();
});

let exited = false;
daemon.on("exit", () => {
  exited = true;
});

function killPid(pid) {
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

function cleanup() {
  killPid(daemon.pid);
  if (exited) {
    return;
  }
  try {
    daemon.kill();
  } catch {
    // ignore
  }
}

function fail(message) {
  console.error("FAIL flow: " + message);
  if (daemonLog.trim()) {
    console.error("--- daemon log ---");
    console.error(daemonLog.trim());
  }
  cleanup();
  process.exit(1);
}

const base = `http://127.0.0.1:${port}`;

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForDaemon() {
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

async function json(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`${init?.method || "GET"} ${url} -> ${res.status} ${text}`);
  }
  return body;
}

function smokeTcbExecutable() {
  const deployModule = require(path.join(repo, "platform-modules", "flow-deploy", "index.js"));
  const entry = deployModule.resolveTcbEntry();
  if (!entry) {
    fail(`${deployModule.TCB_ENTRY_HINT}\n安装指引: npm i -g @cloudbase/cli`);
  }
  console.log("tcb entry: " + entry);

  const version = spawnSync(process.execPath, [entry, "--version"], {
    encoding: "utf8",
    timeout: 30000,
    windowsHide: true
  });
  const output = `${version.stdout || ""}${version.stderr || ""}`.trim();
  if (version.error || version.status !== 0 || !/\d+\.\d+\.\d+/.test(output)) {
    fail(
      `tcb --version 冒烟失败: status=${version.status} error=${
        version.error?.message || ""
      } output=${output}`
    );
  }
  const versionLine = output.split(/\r?\n/).find((line) => /\d+\.\d+\.\d+/.test(line));
  console.log("tcb version: " + (versionLine || output));
}

async function main() {
  smokeTcbExecutable();
  await waitForDaemon();

  const created = await json(base + "/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "demo", requirement })
  });
  if (!created.id) {
    fail("create response has no id");
  }

  const projectDir = path.join(projectsRoot, created.id);
  const indexPath = path.join(projectDir, "index.html");
  if (!fs.existsSync(indexPath)) {
    fail("index.html missing after create");
  }
  if (!fs.readFileSync(indexPath, "utf8").includes(requirement)) {
    fail("index.html does not contain the requirement text");
  }

  const eventsDir = path.join(projectDir, ".gamemagic", "events");
  if (!fs.existsSync(eventsDir)) {
    fail("events directory missing");
  }
  const eventFiles = fs.readdirSync(eventsDir).filter((name) => name.endsWith(".jsonl"));
  if (!eventFiles.length) {
    fail("no jsonl event file");
  }
  const lines = fs
    .readFileSync(path.join(eventsDir, eventFiles[0]), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (lines.length < 1) {
    fail("event stream is empty");
  }

  const runResult = await json(`${base}/api/projects/${encodeURIComponent(created.id)}/run`, {
    method: "POST"
  });
  if (!runResult.url) {
    fail("run response has no url");
  }
  const page = await fetch(runResult.url);
  if (page.status !== 200) {
    fail(`run url responded with ${page.status}`);
  }
  if (!(await page.text()).includes(requirement)) {
    fail("running page does not contain the requirement text");
  }

  const shipResult = await json(`${base}/api/projects/${encodeURIComponent(created.id)}/deploy`, {
    method: "POST"
  });
  if (!shipResult.ok || !shipResult.url) {
    fail("deploy (dry-run) did not return ok + url");
  }

  const taskPath = path.join(projectDir, ".gamemagic", "task.json");
  const taskBefore = JSON.parse(fs.readFileSync(taskPath, "utf8"));
  const checkpoint = taskBefore.checkpoints[taskBefore.checkpoints.length - 1];
  if (!checkpoint) {
    fail("no checkpoint recorded before undo");
  }

  const undoResult = await json(`${base}/api/projects/${encodeURIComponent(created.id)}/undo`, {
    method: "POST"
  });
  if (undoResult.index !== checkpoint.step) {
    fail(`undo index ${undoResult.index} != restored snapshot step ${checkpoint.step}`);
  }
  const rolledBack = fs.readFileSync(indexPath, "utf8");
  if (!rolledBack.includes("{{REQUIREMENT}}")) {
    fail("undo did not restore the placeholder in index.html");
  }

  const eventsAfter = await json(`${base}/api/projects/${encodeURIComponent(created.id)}/events`);
  const undoEvent = eventsAfter.find((item) => item.type === "task.undo");
  if (!undoEvent) {
    fail("event stream has no task.undo event");
  }
  if (undoEvent.payload.toStep !== checkpoint.step) {
    fail("task.undo toStep does not match the restored snapshot step");
  }
  const undoneSteps = undoEvent.payload.undoneSteps || [];
  if (!undoneSteps.includes("replace-requirement") || !undoneSteps.includes("init-meta")) {
    fail("task.undo does not list the reverted steps");
  }

  const listed = await json(`${base}/api/projects`);
  if (listed.some((item) => item.id === created.id)) {
    fail("revoked project is still listed after undoing its creation");
  }

  const runAfterUndo = await fetch(`${base}/api/projects/${encodeURIComponent(created.id)}/run`, {
    method: "POST"
  });
  if (runAfterUndo.ok) {
    fail("run should be rejected after the project was revoked");
  }

  killPid(runResult.pid);
  console.log(
    "PASS flow: tcb --version (real) -> create -> events -> run -> deploy(dry) -> undo(index/events/revoked)"
  );
}

main()
  .then(() => {
    cleanup();
    process.exit(0);
  })
  .catch((err) => {
    fail(err instanceof Error ? err.message : String(err));
  });
