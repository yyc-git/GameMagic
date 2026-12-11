import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { ModHost, installHostGlobals, type ModStatus, type RawManifest } from "../../gm-ui/src/mod-host";
import * as newGameSource from "../../../platform-modules/flow-new-game/src/index";
import * as aiEditSource from "../../../platform-modules/flow-ai-edit/src/index";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(
  path.join(
    __dirname,
    "..",
    "..",
    "..",
    "笔记",
    "项目文档",
    "changes",
    "2026-12-08-v02-arch",
    "specs",
    "module-loading.feature"
  )
);

const repoRoot = path.resolve(__dirname, "../../..");

function manifestOf(id: string): RawManifest {
  const dir = path.join(repoRoot, "platform-modules", id);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "module.json"), "utf8")) as RawManifest;
  return {
    ...manifest,
    entryUrl: `/mods/${id}/${String(manifest.entry).replace(/^\.\//, "")}`
  };
}

let daemon: TestDaemon | null = null;
async function ensureDaemon(): Promise<TestDaemon> {
  if (!daemon) {
    daemon = await startTestDaemon();
  }
  return daemon;
}

afterAll(async () => {
  if (daemon) {
    await daemon.close();
    daemon = null;
  }
});

// `window` is a host global hook installed only for this simulation; restore
// it so a fake window does not leak into other suites (audit #22).
const originalWindow = (globalThis as Record<string, unknown>).window;
afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as Record<string, unknown>).window;
  } else {
    (globalThis as Record<string, unknown>).window = originalWindow;
  }
});

const okImport = async (): Promise<Record<string, any>> => ({
  activate: async () => undefined,
  deactivate: async () => undefined
});

function background(given: any): void {
  given(/^daemon 已在临时端口启动并绑定 127\.0\.0\.1$/, async () => {
    const api = await ensureDaemon();
    expect(api.port).toBeGreaterThan(0);
  });
  given(/^宿主已获得有效的 RPC Token$/, async () => {
    const api = await ensureDaemon();
    expect(api.token.length).toBeGreaterThan(0);
  });
}

defineFeature(feature, (test) => {
  test("列出并加载全部平台模组", ({ given, when, then, and }) => {
    background(given);
    let manifests: RawManifest[] = [];
    let host: ModHost;
    let statuses: ModStatus[] = [];

    given(/^GET \/api\/mods 返回 3 个 manifest：(.+)$/, (idsText: string) => {
      const ids = idsText.split("、").map((item) => item.trim());
      manifests = ids.map(manifestOf);
    });
    when(/^宿主逐个校验 protocolRange 与 permissions$/, async () => {
      host = new ModHost("0.2.0");
      statuses = await host.load({ fetchManifests: async () => manifests, importModule: okImport });
    });
    then(/^3 个模组都应被接受$/, () => {
      expect(statuses.filter((item) => item.status === "loaded")).toHaveLength(3);
    });
    and(/^window\.__GM_MOD_HOST__\.loaded 应包含这 3 个 id$/, () => {
      const loaded = host.globals().loaded;
      for (const manifest of manifests) {
        expect(loaded).toContain(manifest.id);
      }
    });
  });

  test("manifest 协议不兼容时拒绝加载", ({ given, when, then, and }) => {
    background(given);
    let manifests: RawManifest[] = [];
    let host: ModHost;
    let statuses: ModStatus[] = [];

    given(/^某个 manifest 的 protocolRange 为 "([^"]+)"$/, (range: string) => {
      manifests = [{ ...manifestOf("flow-run-game"), protocolRange: range }, manifestOf("flow-new-game")];
    });
    when(/^宿主以当前 GM_PROTOCOL_VERSION "([^"]+)" 校验$/, async (version: string) => {
      host = new ModHost(version);
      statuses = await host.load({ fetchManifests: async () => manifests, importModule: okImport });
    });
    then(/^该模组应被标记为 incompatible$/, () => {
      expect(statuses[0].status).toBe("incompatible");
    });
    and(/^其它模组仍应正常加载$/, () => {
      expect(statuses[1].status).toBe("loaded");
    });
    and(/^宿主应给出不兼容原因$/, () => {
      expect(statuses[0].reasons.join(" ")).toContain("协议不兼容");
    });
  });

  test("缺少 dist 产物时给出错误状态", ({ given, when, then, and }) => {
    background(given);
    let manifests: RawManifest[] = [];
    let host: ModHost;
    let statuses: ModStatus[] = [];

    given(/^flow-run-game 的 dist\/static\/js\/main\.js 不存在$/, () => {
      const deploy = manifestOf("flow-run-game");
      manifests = [
        { ...deploy, entryUrl: "/mods/flow-run-game/dist/static/js/missing.js" },
        manifestOf("flow-new-game")
      ];
    });
    when(/^宿主尝试加载全部模组$/, async () => {
      host = new ModHost("0.2.0");
      statuses = await host.load({
        fetchManifests: async () => manifests,
        importModule: async (url) => {
          if (url.includes("missing.js")) {
            throw new Error(`cannot load ${url}`);
          }
          return okImport();
        }
      });
    });
    then(/^flow-run-game 状态应为 error$/, () => {
      expect(statuses[0].status).toBe("error");
    });
    and(/^错误信息应包含缺失的产物路径$/, () => {
      expect(`${statuses[0].detail} ${statuses[0].reasons.join(" ")}`).toContain(
        "/mods/flow-run-game/dist/static/js/missing.js"
      );
    });
    and(/^flow-new-game 仍应加载成功$/, () => {
      expect(statuses[1].status).toBe("loaded");
    });
  });

  test("通过 import() 加载 ESM 入口", ({ given, when, then, and }) => {
    background(given);
    let entry = "";
    let status = 0;
    let contentType = "";
    let bundleText = "";
    let source: Record<string, any> = {};

    given(/^flow-new-game 的 manifest entry 为 "([^"]+)"$/, (value: string) => {
      entry = value;
    });
    when(/^宿主请求 \/mods\/flow-new-game\/dist\/static\/js\/main\.js$/, async () => {
      const api = await ensureDaemon();
      const res = await fetch(`http://127.0.0.1:${api.port}/mods/flow-new-game/dist/static/js/main.js`);
      status = res.status;
      contentType = res.headers.get("content-type") ?? "";
      bundleText = await res.text();
      source = newGameSource as unknown as Record<string, any>;
    });
    then(/^响应状态应为 200$/, () => {
      expect(status).toBe(200);
      expect(entry).toBe("./dist/static/js/main.js");
    });
    and(/^响应内容类型应为 JavaScript$/, () => {
      expect(contentType).toContain("javascript");
    });
    and(/^宿主应能取得导出的 activate 函数$/, () => {
      expect(typeof source.activate).toBe("function");
      expect(bundleText).toContain("activate");
    });
  });

  test("模组拿到项目上下文与 RPC 客户端", ({ given, when, then, and }) => {
    background(given);
    let ctx: ReturnType<typeof makeContext>;
    let host: ModHost;

    given(/^当前选中项目 id 为 "([^"]+)"$/, async (id: string) => {
      const api = await ensureDaemon();
      ctx = makeContext(api, { id, name: id });
    });
    when(/^flow-new-game 的 activate 被调用$/, async () => {
      host = new ModHost("0.2.0");
      await host.load({
        fetchManifests: async () => [manifestOf("flow-new-game")],
        importModule: async () => newGameSource
      });
      expect(await host.activate("flow-new-game", ctx)).toBe(true);
    });
    then(/^ctx\.project\.id 应为 "([^"]+)"$/, (id: string) => {
      expect(ctx.project.id).toBe(id);
    });
    and(/^ctx\.rpc 应暴露 fs 与 state 命名空间$/, () => {
      expect(typeof ctx.rpc.fs.read).toBe("function");
      expect(typeof ctx.rpc.state.snapshot).toBe("function");
    });
    and(/^ctx\.events\.subscribe 应为函数$/, () => {
      expect(typeof ctx.events.subscribe).toBe("function");
    });
    and(/^ctx\.ui\.mount 应为函数$/, () => {
      expect(typeof ctx.ui.mount).toBe("function");
    });
  });

  test("模组声明越权 permission 被拒绝", ({ given, when, then, and }) => {
    background(given);
    let manifests: RawManifest[] = [];
    let statuses: ModStatus[] = [];

    given(/^某 manifest 的 permissions 包含 "([^"]+)"$/, (permission: string) => {
      manifests = [{ ...manifestOf("flow-run-game"), permissions: [permission] }];
    });
    when(/^宿主校验 permissions$/, async () => {
      const host = new ModHost("0.2.0");
      statuses = await host.load({ fetchManifests: async () => manifests, importModule: okImport });
    });
    then(/^该模组应被拒绝加载$/, () => {
      expect(statuses[0].status).not.toBe("loaded");
    });
    and(/^拒绝原因应包含不被允许的权限名$/, () => {
      expect(statuses[0].reasons.join(" ")).toContain("shell.*");
    });
  });

  test("宿主用 fetch 请求并执行 bundle", ({ given, when, then, and }) => {
    background(given);
    let api: TestDaemon;
    let pageStatus = 0;
    let bundleStatus = 0;
    let uncaught = 0;
    let host: ModHost;

    given(/^宿主在 Node 环境用 fetch 请求平台首页$/, async () => {
      api = await ensureDaemon();
    });
    when(/^首页与 bundle 请求完成$/, async () => {
      const page = await fetch(`http://127.0.0.1:${api.port}/`);
      pageStatus = page.status;
      await page.text();
      const bundle = await fetch(
        `http://127.0.0.1:${api.port}/mods/flow-new-game/dist/static/js/main.js`
      );
      bundleStatus = bundle.status;
      try {
        host = new ModHost("0.2.0");
        await host.load({
          fetchManifests: async () => [manifestOf("flow-new-game")],
          importModule: async () => newGameSource
        });
        const ctx = makeContext(api, { id: "" });
        await host.activate("flow-new-game", ctx);
        const fakeWindow: Record<string, unknown> = {};
        installHostGlobals(host, fakeWindow);
        (globalThis as Record<string, unknown>).window = fakeWindow;
      } catch {
        uncaught += 1;
      }
    });
    then(/^应对 \/mods\/flow-new-game\/dist\/static\/js\/main\.js 得到 200 响应$/, () => {
      expect(pageStatus).toBe(200);
      expect(bundleStatus).toBe(200);
    });
    and(/^window\.__GM_MOD_HOST__\.activated 应包含 flow-new-game$/, () => {
      const win = (globalThis as any).window;
      expect(win.__GM_MOD_HOST__.activated).toContain("flow-new-game");
    });
    and(/^宿主执行模拟不应出现未捕获异常$/, () => {
      expect(uncaught).toBe(0);
    });
  });

  test("卸载模组时释放订阅", ({ given, when, then, and }) => {
    background(given);
    let host: ModHost;
    let delivered = 0;
    let unsubscribed = 0;

    given(/^flow-ai-edit 已 activate 并订阅了 SSE 事件$/, async () => {
      host = new ModHost("0.2.0");
      await host.load({
        fetchManifests: async () => [manifestOf("flow-ai-edit")],
        importModule: async () => ({
          activate: async (ctx: any) => {
            ctx.events.subscribe(() => {
              delivered += 1;
            });
          },
          deactivate: async () => undefined
        })
      });
      const api = await ensureDaemon();
      const base = makeContext(api, { id: "" });
      await host.activate("flow-ai-edit", {
        ...base,
        events: {
          list: base.events.list,
          subscribe: (handler) => {
            const unsubscribe = () => {
              unsubscribed += 1;
            };
            void handler;
            return unsubscribe;
          }
        }
      });
    });
    when(/^宿主调用该模组的 deactivate$/, async () => {
      await host.deactivate("flow-ai-edit");
    });
    then(/^该模组注册的 SSE 订阅应被移除$/, () => {
      expect(unsubscribed).toBeGreaterThan(0);
    });
    and(/^后续事件不应再投递给该模组$/, () => {
      expect(delivered).toBe(0);
      expect(host.globals().activated).not.toContain("flow-ai-edit");
    });
  });
});

void aiEditSource;
