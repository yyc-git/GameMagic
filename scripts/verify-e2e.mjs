import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const repo = process.cwd();
const distIndex = path.join(repo, "packages", "gm-ui", "dist", "index.html");
if (!fs.existsSync(distIndex)) {
  console.error("FAIL e2e: packages/gm-ui/dist/index.html missing, run `yarn build:ui` first");
  process.exit(1);
}

const projectsRoot = path.join(repo, ".tmp", `verify-e2e-${Date.now()}`);
fs.mkdirSync(projectsRoot, { recursive: true });
const port = 45000 + Math.floor(Math.random() * 1000);
const daemon = spawn(
  process.execPath,
  ["--import", "tsx", path.join(repo, "packages", "gm-daemon", "src", "index.ts")],
  {
    cwd: repo,
    env: {
      ...process.env,
      GM_PORT: String(port),
      GM_PROJECTS_DIR: projectsRoot,
      GM_REPO_ROOT: repo
    },
    stdio: ["ignore", "pipe", "pipe"]
  }
);

let log = "";
daemon.stdout.on("data", (chunk) => {
  log += chunk.toString();
});
daemon.stderr.on("data", (chunk) => {
  log += chunk.toString();
});

const base = `http://127.0.0.1:${port}`;
const requirement = "做一个打砖块小游戏";

function killDaemon() {
  killPid(daemon.pid);
}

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

function fail(message) {
  console.error("FAIL e2e: " + message);
  if (log.trim()) {
    console.error(log.trim());
  }
  killDaemon();
  process.exit(1);
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await fetch(base + "/api/health");
      if (res.ok) {
        break;
      }
    } catch {
      // retry
    }
    if (i === 119) {
      fail("daemon not ready");
    }
    await sleep(150);
  }

  const page = await fetch(base + "/");
  const html = await page.text();
  if (!page.ok || !html.includes('<div id="root">')) {
    fail("UI shell is not served at /");
  }

  const created = await fetch(base + "/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "e2e-demo", requirement })
  }).then((res) => res.json());

  const projects = await fetch(base + "/api/projects").then((res) => res.json());
  const found = projects.find((item) => item.id === created.id);
  if (!found || found.requirement !== requirement) {
    fail("created project or its requirement is not visible through the API used by the UI");
  }

  const events = await fetch(`${base}/api/projects/${encodeURIComponent(created.id)}/events`).then(
    (res) => res.json()
  );
  if (!events.length) {
    fail("event stream is empty");
  }

  console.log(
    "PASS e2e (fetch fallback, Playwright not used): UI shell served, project created, requirement visible, events present"
  );
}

main()
  .then(() => {
    killDaemon();
    process.exit(0);
  })
  .catch((err) => fail(err instanceof Error ? err.message : String(err)));
