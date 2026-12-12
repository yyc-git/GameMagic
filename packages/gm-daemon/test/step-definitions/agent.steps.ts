import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import { MIN_HERMES_VERSION } from "../../../gm-agent/src/index";
import { startTestDaemon, type TestDaemon } from "../helpers";

const feature = loadFeature(path.join(__dirname, "..", "features", "agent.feature"));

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

defineFeature(feature, (test) => {
  test("缺少 agent 时报告 missing 且需要下载", ({ given, when, then, and }) => {
    let health: any;
    let provision: any;

    given(/^一个没有安装 hermes 的环境$/, () => {
      saveEnv();
      const empty = fs.mkdtempSync(path.join(os.tmpdir(), "gm-agent-empty-"));
      const local = fs.mkdtempSync(path.join(os.tmpdir(), "gm-agent-local-"));
      process.env.PATH = empty;
      process.env.LOCALAPPDATA = local;
      process.env.APPDATA = local;
      process.env.GM_HERMES_ENTRY = path.join(empty, "does-not-exist-hermes.exe");
    });

    when(/^读取 sys\.health$/, async () => {
      api = await startTestDaemon();
      health = await api.rpc<any>(RPC.sys.health, {});
    });

    then(/^agent\.source 应为 "([^"]+)"$/, (source: string) => {
      expect(health.agent.source).toBe(source);
    });

    and(/^agent\.available 应为 false 且 needDownload 应为 true$/, () => {
      expect(health.agent.available).toBe(false);
      expect(health.agent.needDownload).toBe(true);
    });

    when(/^读取 sys\.agentProvision$/, async () => {
      provision = await api!.rpc<any>(RPC.sys.agentProvision, {});
    });

    then(/^返回需要下载且带大小、URL 与提示$/, () => {
      expect(provision.needDownload).toBe(true);
      expect(typeof provision.sizeBytes).toBe("number");
      expect(typeof provision.url).toBe("string");
      expect(typeof provision.hint).toBe("string");
    });

    and(/^minVersion 应等于平台最低版本$/, () => {
      expect(provision.minVersion).toBe(MIN_HERMES_VERSION);
    });
  });

  test("可用的 hermes 被报告为 system 并带版本", ({ given, when, then, and }) => {
    let health: any;
    let provision: any;

    given(/^一个可用的 hermes ([\d.]+)$/, (version: string) => {
      saveEnv();
      const stub = makeAgentStub(version);
      process.env.GM_HERMES_ENTRY = stub.entry;
    });

    when(/^读取 sys\.health$/, async () => {
      api = await startTestDaemon();
      health = await api.rpc<any>(RPC.sys.health, {});
    });

    then(/^agent\.available 应为 true 且 source 应为 "([^"]+)"$/, (source: string) => {
      expect(health.agent.available).toBe(true);
      expect(health.agent.source).toBe(source);
    });

    and(/^agent\.version 应为 "([^"]+)" 且 needDownload 应为 false$/, (version: string) => {
      expect(health.agent.version).toBe(version);
      expect(health.agent.needDownload).toBe(false);
    });

    when(/^读取 sys\.agentProvision$/, async () => {
      provision = await api!.rpc<any>(RPC.sys.agentProvision, {});
    });

    then(/^返回不需要下载$/, () => {
      expect(provision.needDownload).toBe(false);
    });
  });

  test("过旧的 hermes 视为不可用", ({ given, when, then, and }) => {
    let health: any;

    given(/^一个过旧的 hermes ([\d.]+)$/, (version: string) => {
      saveEnv();
      const stub = makeAgentStub(version);
      process.env.GM_HERMES_ENTRY = stub.entry;
    });

    when(/^读取 sys\.health$/, async () => {
      api = await startTestDaemon();
      health = await api.rpc<any>(RPC.sys.health, {});
    });

    then(/^agent\.version 应为 "([^"]+)"$/, (version: string) => {
      expect(health.agent.version).toBe(version);
    });

    and(/^agent\.available 应为 false 且 needDownload 应为 true$/, () => {
      expect(health.agent.available).toBe(false);
      expect(health.agent.needDownload).toBe(true);
    });
  });

  test("解压脚本使用 -File 参数数组而非 -Command", ({ given, when, then, and }) => {
    let source = "";

    given(/^读取 gm-agent 的源码$/, () => {
      source = fs.readFileSync(
        path.join(__dirname, "..", "..", "..", "gm-agent", "src", "index.ts"),
        "utf8"
      );
    });

    when(/^检查 zip 解压调用$/, () => {
      expect(source.length).toBeGreaterThan(0);
    });

    then(/^源码不应包含 "([^"]+)"$/, (token: string) => {
      expect(source).not.toContain(token);
    });

    and(/^源码应包含 "([^"]+)" 与 Expand-Archive 参数数组$/, (token: string) => {
      expect(source).toContain(token);
      expect(source).toContain("Expand-Archive -LiteralPath $Archive -DestinationPath $Destination");
    });
  });
});
