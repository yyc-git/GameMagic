import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import type {
  PlatformModuleDefinition,
  PlatformModuleStatus,
  PlatformModulesView
} from "gm-protocol";
import { RPC } from "gm-protocol";
import { PlatformModuleRegistry } from "gm-kernel";
import {
  loadPlatformRegistry,
  platformModulesView,
  type PlatformModuleRecord,
  type PlatformRegistryLoad
} from "../../src/platform-registry";
import { dispatch } from "../../src/rpc";
import { resolveRef } from "../../src/paths";

const feature = loadFeature(path.join(__dirname, "..", "features", "platform-registry.feature"));
const repoRoot = path.resolve(__dirname, "../../../..");

let load: PlatformRegistryLoad;

function loadRepo(): PlatformRegistryLoad {
  process.env.GM_REPO_ROOT = repoRoot;
  return loadPlatformRegistry();
}

function makeDefinition(
  id: string,
  kind: string,
  priority: number,
  op = "run.report"
): PlatformModuleDefinition {
  return {
    schemaVersion: 1,
    id,
    kind: kind as PlatformModuleDefinition["kind"],
    version: "0.3.0",
    label: id,
    enabled: true,
    priority,
    entry: `platform-modules/${id}/dist/static/js/main.js`,
    protocolRange: "^0.2.0",
    layer: "platform",
    permissions: [],
    steps: [{ id: "step", title: "step", op, required: true }]
  };
}

function writePackage(
  root: string,
  name: string,
  rootManifest: Record<string, unknown>,
  definition: Record<string, unknown>
): void {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "module.json"), JSON.stringify(rootManifest, null, 2), "utf8");
  fs.writeFileSync(
    path.join(dir, "src", "module.json"),
    JSON.stringify(definition, null, 2),
    "utf8"
  );
}

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "gm-registry-bdd-"));
}

function walkSources(dir: string, out: string[]): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".tmp") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSources(full, out);
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

defineFeature(feature, (test) => {
  test("只有三个平台种类", ({ given, when, then, and }) => {
    const defaults: Record<string, PlatformModuleDefinition | undefined> = {};
    let view: PlatformModulesView;

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      const project = load.definitions.get("platform-project");
      expect(project).toBeTruthy();
      expect(project?.definition.label).toBeTruthy();
    });
    when(
      /^内核分别按种类 "([^"]+)" "([^"]+)" "([^"]+)" 请求默认模组$/,
      (first: string, second: string, third: string) => {
        for (const kind of [first, second, third]) {
          defaults[kind] = load.registry.defaultOf(kind);
        }
        view = platformModulesView(load);
      }
    );
    then(/^每个种类都应解析到一个默认模组$/, () => {
      for (const kind of Object.keys(defaults)) {
        expect(defaults[kind]).toBeTruthy();
      }
    });
    and(/^每种种类的默认模组 id 应为 (.+)$/, (text: string) => {
      // Real repo data (loadRepo() -> loadPlatformRegistry scans
      // platform-modules/). This locks the actual default, not just "some
      // module resolved": priority 200 on every platform-* must beat the
      // flow-* fallbacks at 100.
      const expected = [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
      const kinds = Object.keys(defaults);
      expect(kinds).toEqual(["platform.project", "platform.edit", "platform.run"]);
      expect(expected).toHaveLength(kinds.length);
      kinds.forEach((kind, index) => {
        expect(defaults[kind]?.id).toBe(expected[index]);
      });
    });
    and(/^注册表中的平台种类数量应为 3$/, () => {
      expect(load.registry.kinds()).toHaveLength(3);
    });
    and(/^注册表中不应存在模板种类$/, () => {
      expect(load.registry.kinds().some((kind) => kind.includes("template"))).toBe(false);
    });
    and(/^返回结果不应包含任何文件系统绝对路径$/, () => {
      expect(JSON.stringify(view)).not.toMatch(/[A-Za-z]:[\\/]/);
    });
  });

  test("模板只作为资产存在", ({ given, when, then, and }) => {
    let kinds: string[] = [];

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    when(/^读取平台种类列表$/, () => {
      kinds = load.registry.kinds();
    });
    then(/^种类列表中不应包含任何模板类型条目$/, () => {
      expect(kinds.some((kind) => kind.includes("template"))).toBe(false);
    });
    and(/^资产库中应存在 "([^"]+)"$/, (assetId: string) => {
      expect(load.assets.has(assetId)).toBe(true);
    });
    and(
      /^模组 "([^"]+)" 的 assets\.template 应为 "([^"]+)"$/,
      (moduleId: string, assetId: string) => {
        const entry = load.definitions.get(moduleId);
        expect(entry?.definition.assets?.template).toBe(assetId);
      }
    );
  });

  test("每个模组是独立 package", ({ given, when, then, and }) => {
    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    when(/^扫描 platform-modules 目录$/, () => {
      expect(fs.existsSync(path.join(repoRoot, "platform-modules"))).toBe(true);
    });
    then(/^"([^"]+)" 应存在$/, (relative: string) => {
      expect(fs.existsSync(path.join(repoRoot, relative))).toBe(true);
    });
    and(/^"([^"]+)" 应存在$/, (relative: string) => {
      expect(fs.existsSync(path.join(repoRoot, relative))).toBe(true);
    });
    and(/^"([^"]+)" 应存在$/, (relative: string) => {
      expect(fs.existsSync(path.join(repoRoot, relative))).toBe(true);
    });
    and(/^"([^"]+)" 应存在$/, (relative: string) => {
      expect(fs.existsSync(path.join(repoRoot, relative))).toBe(true);
    });
    and(/^"([^"]+)" 应存在$/, (relative: string) => {
      expect(fs.existsSync(path.join(repoRoot, relative))).toBe(true);
    });
    and(/^"([^"]+)" 应存在$/, (relative: string) => {
      expect(fs.existsSync(path.join(repoRoot, relative))).toBe(true);
    });
    and(/^"([^"]+)" 中应只包含 module\.json（无 index\.ts）$/, (relative: string) => {
      const names = fs.readdirSync(path.join(repoRoot, relative));
      expect(names).toContain("module.json");
      expect(names).not.toContain("index.ts");
    });
  });

  test("同种类多实现时按 priority 选择", ({ given, when, then, and }) => {
    let registry = new PlatformModuleRegistry();
    let kind = "";
    let chosen: PlatformModuleDefinition | undefined;

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    given(
      /^存在两个 enabled 的 "([^"]+)" 模组，priority 分别为 (\d+) 和 (\d+)$/,
      (moduleKind: string, first: string, second: string) => {
        kind = moduleKind;
        registry = new PlatformModuleRegistry();
        registry.register(makeDefinition("high", moduleKind, Number(first)));
        registry.register(makeDefinition("low", moduleKind, Number(second)));
      }
    );
    when(/^内核按种类 "([^"]+)" 请求默认模组$/, (moduleKind: string) => {
      chosen = registry.defaultOf(moduleKind);
    });
    then(/^应选择 priority 为 100 的模组$/, () => {
      expect(chosen?.id).toBe("high");
    });
    and(/^另一个模组应保留为 alternate$/, () => {
      expect(registry.alternatesOf(kind).map((definition) => definition.id)).toContain("low");
    });
  });

  test("种类无实现时返回结构化错误", ({ given, when, then, and }) => {
    let registry = new PlatformModuleRegistry();
    let resolved: ReturnType<PlatformModuleRegistry["resolve"]>;

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    given(/^注册表中不存在 "([^"]+)" 种类$/, (kind: string) => {
      registry = new PlatformModuleRegistry();
      expect(registry.defaultOf(kind)).toBeUndefined();
    });
    when(/^内核按种类 "([^"]+)" 请求默认模组$/, (kind: string) => {
      resolved = registry.resolve(kind);
    });
    then(/^应返回错误 "([^"]+)"$/, (code: string) => {
      expect(resolved.error?.code).toBe(code);
    });
    and(/^健康检查的 missing 列表应包含 "([^"]+)"$/, (kind: string) => {
      expect(registry.missingKinds()).toContain(kind);
    });
  });

  test("模组定义了未知步骤 op 时拒绝加载", ({ given, when, then, and }) => {
    let badLoad: PlatformRegistryLoad;
    let entry: PlatformModuleRecord | undefined;

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    given(/^某模组定义的步骤 op 为 "([^"]+)"$/, (op: string) => {
      const root = tempRoot();
      writePackage(
        root,
        "bad-op",
        {
          name: "bad-op",
          id: "bad-op",
          kind: "platform.run",
          version: "0.3.0",
          entry: "dist/static/js/main.js",
          protocolRange: "^0.2.0",
          layer: "platform"
        },
        {
          schemaVersion: 1,
          label: "bad",
          enabled: true,
          priority: 100,
          steps: [{ id: "step", title: "step", op, required: true }]
        }
      );
      badLoad = loadPlatformRegistry({ moduleRoot: root });
    });
    when(/^平台注册表加载该模组$/, () => {
      entry = badLoad.definitions.get("bad-op");
    });
    then(/^该模组状态应为 "([^"]+)"$/, (status: string) => {
      expect(entry?.status).toBe(status as PlatformModuleStatus);
    });
    and(/^该模组不应成为任何种类的默认模组$/, () => {
      expect(badLoad.registry.defaultOf("platform.run")?.id).not.toBe("bad-op");
    });
  });

  test("新增 package 不需要改集中配置", ({ given, when, then, and }) => {
    let root = "";
    let extraLoad: PlatformRegistryLoad;

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    given(/^新增一个自包含的 "([^"]+)" package$/, () => {
      root = tempRoot();
      writePackage(
        root,
        "platform-extra",
        {
          name: "platform-extra",
          id: "platform-extra",
          kind: "platform.run",
          version: "0.3.0",
          entry: "dist/static/js/main.js",
          protocolRange: "^0.2.0",
          layer: "platform"
        },
        {
          schemaVersion: 1,
          label: "extra",
          enabled: true,
          priority: 100,
          steps: [{ id: "report", title: "report", op: "run.report", required: true }]
        }
      );
    });
    when(/^平台注册表重新扫描$/, () => {
      extraLoad = loadPlatformRegistry({ moduleRoot: root });
    });
    then(/^该 package 应被自动发现$/, () => {
      expect(extraLoad.definitions.has("platform-extra")).toBe(true);
    });
    and(/^不需要修改任何集中式模组配置文件$/, () => {
      expect(extraLoad.registry.list("platform.run").some((item) => item.definition.id === "platform-extra")).toBe(
        true
      );
      expect(fs.existsSync(path.join(repoRoot, "config", "platform-modules"))).toBe(false);
    });
  });

  test("源码中不出现具体模组 id", ({ given, when, then }) => {
    let matches: string[] = [];

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    when(/^搜索 packages 下所有 gm-\* 的 src 中的\s*(.+)$/, (names: string) => {
      void names;
      // The obsolete ids live in a fixture outside the scanned trees so this
      // spec itself never hard-codes a module id.
      const patterns = fs
        .readFileSync(path.join(repoRoot, "scripts", "obsolete-module-ids.txt"), "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const packagesDir = path.join(repoRoot, "packages");
      const roots = fs
        .readdirSync(packagesDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.startsWith("gm-"))
        .map((entry) => path.join(packagesDir, entry.name, "src"));
      const files = roots.flatMap((root) => (fs.existsSync(root) ? walkSources(root, []) : []));
      for (const file of files) {
        const text = fs.readFileSync(file, "utf8");
        for (const pattern of patterns) {
          if (text.includes(pattern)) {
            matches.push(`${path.relative(repoRoot, file)}: ${pattern}`);
          }
        }
      }
    });
    then(/^搜索结果应为空$/, () => {
      expect(matches).toEqual([]);
    });
  });

  test("RPC 暴露平台模组视图", ({ given, when, then, and }) => {
    let view: PlatformModulesView;

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    when(/^通过 RPC 读取已注册的平台模组$/, async () => {
      process.env.GM_REPO_ROOT = repoRoot;
      view = (await dispatch(RPC.sys.platformModules, {})) as PlatformModulesView;
    });
    then(/^返回结果应只包含 id、label 与 status$/, () => {
      for (const list of Object.values(view.kinds)) {
        for (const item of list) {
          expect(Object.keys(item).sort()).toEqual(["id", "label", "status"]);
        }
      }
    });
    and(/^返回结果中的平台种类数量应为 3$/, () => {
      expect(Object.keys(view.kinds)).toHaveLength(3);
    });
    and(/^返回结果不应包含任何文件系统绝对路径$/, () => {
      expect(JSON.stringify(view)).not.toMatch(/[A-Za-z]:[\\/]/);
    });
  });

  test("模板资产可通过 asset 根只读访问", ({ given, when, then, and }) => {
    let content = "";

    given(/^平台注册表已扫描 platform-modules\/\*\/module\.json$/, () => {
      load = loadRepo();
    });
    given(/^每个 package 的 src\/module\.json 已被读取并与包元信息合并$/, () => {
      expect(load.definitions.size).toBeGreaterThan(0);
    });
    when(/^以 asset 根读取 "([^"]+)" 的 "([^"]+)"$/, (assetId: string, relative: string) => {
      process.env.GM_REPO_ROOT = repoRoot;
      const target = resolveRef({ root: "asset", assetId, path: relative });
      content = fs.readFileSync(target, "utf8");
    });
    then(/^应返回文件内容$/, () => {
      expect(content.length).toBeGreaterThan(0);
    });
    and(/^以 asset 根写入应被拒绝 "([^"]+)"$/, (code: string) => {
      let caught: unknown;
      try {
        resolveRef(
          { root: "asset", assetId: "template.GameScaffold", path: "index.html" },
          { write: true }
        );
      } catch (err) {
        caught = err;
      }
      expect((caught as { code?: string } | undefined)?.code).toBe(code);
    });
  });
});
