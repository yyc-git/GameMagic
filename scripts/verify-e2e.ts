import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const repo = process.cwd();
const distIndex = path.join(repo, "packages", "gm-ui", "dist", "index.html");
if (!fs.existsSync(distIndex)) {
  console.error("FAIL e2e: packages/gm-ui/dist/index.html missing, run `yarn build` first");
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
daemon.stdout.on("data", (chunk) => (log += chunk.toString()));
daemon.stderr.on("data", (chunk) => (log += chunk.toString()));

const base = `http://127.0.0.1:${port}`;

function killDaemon(): void {
  if (!daemon.pid) {
    return;
  }
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(daemon.pid), "/T", "/F"], { windowsHide: true });
  } else {
    try {
      process.kill(daemon.pid, "SIGTERM");
    } catch {
      // ignore
    }
  }
}

function fail(message: string): never {
  console.error("FAIL e2e: " + message);
  if (log.trim()) {
    console.error(log.trim());
  }
  killDaemon();
  process.exit(1);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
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
  // N3a: the UI token now ships inside the same-origin HTML; /api/session is
  // no longer a token-minting endpoint.
  const tokenMatch = /window\.__GM_TOKEN__\s*=\s*"([^"]+)"/.exec(html);
  if (!tokenMatch) {
    fail("UI shell does not carry an injected session token");
  }
  const pageToken = tokenMatch[1];

  // Modules are pure JSON now: they are discoverable and their definitions are
  // available through sys.platformModules, but there is no code bundle to serve.
  const mods = (await fetch(base + "/api/mods").then((res) => res.json())) as {
    id: string;
  }[];
  const project = mods.find((mod) => mod.id === "platform-project");
  if (!project) {
    fail("/api/mods does not expose platform-project");
  }
  const view = (await fetch(base + "/api/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-GM-Token": pageToken },
    body: JSON.stringify({
      v: 1,
      id: "e2e-mod",
      modId: "test",
      method: "sys.platformModules",
      params: {}
    })
  }).then((res) => res.json())) as {
    ok: boolean;
    result?: { kinds: Record<string, { id: string; status: string }[]> };
  };
  const available = view.result?.kinds["platform.project"]?.find(
    (item) => item.id === "platform-project"
  );
  if (!view.ok || available?.status !== "available") {
    fail("sys.platformModules does not report platform-project available");
  }
  const rpc = await fetch(base + "/api/rpc", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-GM-Token": pageToken },
    body: JSON.stringify({ v: 1, id: "e2e", modId: "test", method: "sys.health", params: {} })
  }).then((res) => res.json());
  if (!rpc.ok) {
    fail("RPC sys.health failed");
  }
  console.log(
    "PASS e2e: UI shell (injected token), /api/mods, sys.platformModules, RPC sys.health"
  );
}

main()
  .then(() => {
    killDaemon();
    process.exit(0);
  })
  .catch((err) => fail(err instanceof Error ? err.message : String(err)));
