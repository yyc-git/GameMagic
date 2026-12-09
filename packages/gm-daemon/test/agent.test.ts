import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { RPC } from "gm-protocol";
import { MIN_HERMES_VERSION } from "../../gm-agent/src/index";
import { startTestDaemon, type TestDaemon } from "./helpers";

let api: TestDaemon | null = null;
const saved: Record<string, string | undefined> = {};

function saveEnv(): void {
  for (const key of ["PATH", "GM_HERMES_ENTRY", "LOCALAPPDATA", "APPDATA", "GM_AGENT_URL"]) {
    saved[key] = process.env[key];
  }
}

function restoreEnv(): void {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function makeAgentStub(version: string): { dir: string; entry: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-agent-stub-"));
  const entry = path.join(dir, "hermes.cjs");
  fs.writeFileSync(entry, `console.log('hermes ${version}');\n`, "utf8");
  return { dir, entry };
}

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
  restoreEnv();
});

describe("agent distribution", () => {
  test("missing agent reports source=missing and needDownload=true", async () => {
    saveEnv();
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "gm-agent-empty-"));
    const local = fs.mkdtempSync(path.join(os.tmpdir(), "gm-agent-local-"));
    process.env.PATH = empty;
    process.env.LOCALAPPDATA = local;
    process.env.APPDATA = local;
    process.env.GM_HERMES_ENTRY = path.join(empty, "does-not-exist-hermes.exe");

    api = await startTestDaemon();
    const health = await api.rpc<any>(RPC.sys.health, {});
    expect(health.agent.source).toBe("missing");
    expect(health.agent.available).toBe(false);
    expect(health.agent.needDownload).toBe(true);

    const provision = await api.rpc<any>(RPC.sys.agentProvision, {});
    expect(provision.needDownload).toBe(true);
    expect(typeof provision.sizeBytes).toBe("number");
    expect(typeof provision.url).toBe("string");
    expect(typeof provision.hint).toBe("string");
    expect(provision.minVersion).toBe(MIN_HERMES_VERSION);
  });

  test("a usable hermes is reported as system with its version", async () => {
    saveEnv();
    const stub = makeAgentStub("0.23.4");
    process.env.GM_HERMES_ENTRY = stub.entry;

    api = await startTestDaemon();
    const health = await api.rpc<any>(RPC.sys.health, {});
    expect(health.agent.available).toBe(true);
    expect(health.agent.source).toBe("system");
    expect(health.agent.version).toBe("0.23.4");
    expect(health.agent.needDownload).toBe(false);

    const provision = await api.rpc<any>(RPC.sys.agentProvision, {});
    expect(provision.needDownload).toBe(false);
  });

  test("an outdated hermes counts as unavailable", async () => {
    saveEnv();
    const stub = makeAgentStub("0.0.1");
    process.env.GM_HERMES_ENTRY = stub.entry;

    api = await startTestDaemon();
    const health = await api.rpc<any>(RPC.sys.health, {});
    expect(health.agent.version).toBe("0.0.1");
    expect(health.agent.available).toBe(false);
    expect(health.agent.needDownload).toBe(true);
  });

  test("N8: zip extraction uses -File with an argument array, never -Command", () => {
    const source = fs.readFileSync(
      path.join(__dirname, "..", "..", "gm-agent", "src", "index.ts"),
      "utf8"
    );
    expect(source).not.toContain("-Command");
    expect(source).toContain('"-File"');
    expect(source).toContain("Expand-Archive -LiteralPath $Archive -DestinationPath $Destination");
  });
});
