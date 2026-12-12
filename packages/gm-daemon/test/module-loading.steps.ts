import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import { loadPlatformRegistry } from "../src/platform-registry";
import { startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(
  path.join(__dirname, "..", "..", "..", "specs", "module-loading.feature")
);

const repoRoot = path.resolve(__dirname, "../../..");

let api: TestDaemon | null = null;

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
});

function background(given: any): void {
  given(/^daemon 已在临时端口启动并绑定 127\.0\.0\.1$/, async () => {
    api = await startTestDaemon();
    expect(api.port).toBeGreaterThan(0);
  });
  given(/^宿主已获得有效的 RPC Token$/, () => {
    expect(api!.token.length).toBeGreaterThan(0);
  });
  given(/^已扫描 platform-modules 下的全部模组$/, () => {
    process.env.GM_REPO_ROOT = repoRoot;
  });
}

defineFeature(feature, (test) => {
  test("平台模组是纯 JSON 定义并按种类注册", ({ given, when, then, and }) => {
    background(given);
    let load: ReturnType<typeof loadPlatformRegistry>;

    when(/^按种类读取默认模组$/, () => {
      load = loadPlatformRegistry();
      expect(load.registry.kinds()).toHaveLength(3);
    });
    then(/^三个平台模组都应可用$/, () => {
      for (const id of ["platform-project", "platform-edit", "platform-run"]) {
        expect(load.definitions.get(id)?.status).toBe("available");
      }
    });
    and(/^每个模组的 src 中不应包含任何 TypeScript 文件$/, () => {
      for (const id of ["platform-project", "platform-edit", "platform-run"]) {
        const dir = path.join(repoRoot, "platform-modules", id, "src");
        const names = fs.readdirSync(dir);
        expect(names).toContain("module.json");
        expect(names.some((name) => name.endsWith(".ts"))).toBe(false);
      }
    });
  });

  test("模组定义的步骤 op 必须在运行时 op 表中", ({ given, when, then, and }) => {
    background(given);
    let load: ReturnType<typeof loadPlatformRegistry>;

    when(/^检查每个模组的全部步骤$/, () => {
      load = loadPlatformRegistry();
      expect(load.definitions.size).toBeGreaterThanOrEqual(3);
    });
    then(/^不应存在未知 op$/, () => {
      for (const record of load.definitions.values()) {
        expect(record.status).not.toBe("invalid-op");
      }
    });
  });

  test("RPC 暴露的模组视图不泄露文件系统路径", ({ given, when, then, and }) => {
    background(given);
    let view: any;

    when(/^通过 RPC 读取平台模组视图$/, async () => {
      view = await api!.rpc(RPC.sys.platformModules);
    });
    then(/^返回结果中不应包含绝对路径$/, () => {
      expect(JSON.stringify(view)).not.toMatch(/[A-Za-z]:[\\/]/);
    });
    and(/^返回的种类数量应为 3$/, () => {
      expect(Object.keys(view.kinds)).toHaveLength(3);
    });
  });
});
