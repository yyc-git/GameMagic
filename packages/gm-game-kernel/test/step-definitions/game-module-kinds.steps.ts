import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import {
  createGameKernel,
  GameModuleRegistry,
  GAME_MODULE_KIND_UNKNOWN,
  GAME_MODULE_MANIFEST_INVALID,
  loadGameModules,
  type GameKernel,
  type GameModule,
  type RenderOutput
} from "../../src/index";

const feature = loadFeature(path.join(__dirname, "..", "features", "game-module-kinds.feature"));
const repoRoot = path.resolve(__dirname, "../../../..");

let gameKernel: GameKernel;
let logicUpdateCalls = 0;
let logicRenderCalls = 0;
let logicLastDt = -1;
let initOrder: string[] = [];
let registry: GameModuleRegistry;
let registerError: unknown;
let manifest: Record<string, unknown>;

defineFeature(feature, (test) => {
  test("page 模组在 init 时渲染 panels", ({ given, when, then }) => {
    given(/^注册 game-ui-home 的 game\.page 模组$/, () => {
      gameKernel = createGameKernel({ moduleRoots: [path.join(repoRoot, "game-modules")] });
      expect(gameKernel.modules().find((mod) => mod.id === "game-ui-home")?.kind).toBe("game.page");
    });

    when(/^内核 init$/, () => {
      gameKernel.init(["game-ui-home"]);
    });

    then(/^挂载的渲染结果应包含 3 个 panels$/, () => {
      const mounted = gameKernel.mounted();
      expect(mounted).toHaveLength(1);
      const rendered = mounted[0] as RenderOutput;
      const output = rendered.output as { panels: { id: string; label: string }[] };
      expect(output.panels).toHaveLength(3);
      expect(output.panels.map((panel) => panel.id)).toEqual([
        "project-list",
        "run-preview",
        "ai-panel"
      ]);
    });
  });

  test("logic 模组只 update 不 render", ({ given, when, then, and }) => {
    given(/^装载一个 game\.logic 探针模组$/, () => {
      logicUpdateCalls = 0;
      logicRenderCalls = 0;
      logicLastDt = -1;
      const probe: GameModule = {
        kind: "game.logic",
        id: "logic-probe",
        update(dt) {
          logicUpdateCalls += 1;
          logicLastDt = dt;
        },
        render() {
          logicRenderCalls += 1;
        }
      };
      gameKernel = createGameKernel({ modules: [probe] });
      gameKernel.init();
    });

    when(/^内核 frame (\d+)$/, (dt: string) => {
      gameKernel.frame(Number(dt));
    });

    then(/^logic 的 update 被调用 (\d+) 次$/, (count: string) => {
      expect(logicUpdateCalls).toBe(Number(count));
      expect(logicLastDt).toBe(16);
    });

    and(/^logic 不参与 render$/, () => {
      expect(logicRenderCalls).toBe(0);
      const renderedForLogic = gameKernel
        .logs()
        .filter((entry) => entry.type === "render" && entry.moduleId === "logic-probe");
      expect(renderedForLogic).toHaveLength(0);
    });
  });

  test("混合注册时 init 顺序 page 先 logic 后", ({ given, when, then }) => {
    given(/^先 logic 后 page 混合注册$/, () => {
      initOrder = [];
      const logicMod: GameModule = {
        kind: "game.logic",
        id: "logic-probe",
        init() {
          initOrder.push("logic-probe");
        }
      };
      const pageMod: GameModule = {
        kind: "game.page",
        id: "page-probe",
        init() {
          initOrder.push("page-probe");
        },
        render() {
          return { page: "home", title: "probe", panels: [] };
        }
      };
      gameKernel = createGameKernel({ modules: [logicMod, pageMod] });
    });

    when(/^内核 init$/, () => {
      gameKernel.init();
    });

    then(/^init 顺序应为 "([^"]+)" "([^"]+)"$/, (first: string, second: string) => {
      expect(initOrder).toEqual([first, second]);
      expect(initOrder).toEqual(["page-probe", "logic-probe"]);
    });
  });

  test("未知 kind 报错", ({ given, when, then }) => {
    given(/^注册一个未知 kind 的模组$/, () => {
      registry = new GameModuleRegistry();
      registerError = undefined;
    });

    when(/^尝试注册$/, () => {
      try {
        registry.register({
          id: "mystery",
          kind: "game.mystery" as never,
          dir: "",
          definition: { id: "mystery", kind: "game.mystery" } as never
        });
      } catch (err) {
        registerError = err;
      }
    });

    then(/^抛出错误码 E_GAME_MODULE_KIND_UNKNOWN$/, () => {
      expect(registerError).toBeInstanceOf(Error);
      expect((registerError as { code?: string }).code).toBe(GAME_MODULE_KIND_UNKNOWN);
    });
  });

  test("坏 JSON 的 module.json 必须报错而不是被静默跳过", ({ given, when, then }) => {
    let tmpRoot = "";
    let thrown: unknown;

    given(/^一个 module.json 语法错误的模组目录$/, () => {
      tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "gm-bad-manifest-"));
      const dir = path.join(tmpRoot, "broken");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "module.json"), "{ broken json", "utf8");
    });

    when(/^加载该目录的游戏模组$/, () => {
      try {
        loadGameModules([tmpRoot]);
      } catch (error) {
        thrown = error;
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    });

    then(/^抛出错误码 E_GAME_MODULE_MANIFEST_INVALID$/, () => {
      expect(thrown).toBeInstanceOf(Error);
      expect((thrown as { code?: string }).code).toBe(GAME_MODULE_MANIFEST_INVALID);
    });
  });

  function loadFromTemp(dirName: string, manifest: string): { root: string; error?: unknown } {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-bad-manifest-"));
    const dir = path.join(root, dirName);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "module.json"), manifest, "utf8");
    let error: unknown;
    try {
      loadGameModules([root]);
    } catch (caught) {
      error = caught;
    }
    fs.rmSync(root, { recursive: true, force: true });
    return { root, error };
  }

  test("protocol 与 kind 不匹配必须报错", ({ given, when, then, and }) => {
    let loaded: { error?: unknown } = {};

    given(/^一个 game\.page 却声明了 gm-protocol 的模组目录$/, () => {
      loaded = loadFromTemp(
        "wrong-protocol",
        JSON.stringify({ id: "wrong-protocol", kind: "game.page", protocol: "gm-protocol" })
      );
    });

    when(/^加载该目录的游戏模组$/, () => {
      expect(loaded).toBeDefined();
    });

    then(/^抛出错误码 E_GAME_MODULE_MANIFEST_INVALID$/, () => {
      expect(loaded.error).toBeInstanceOf(Error);
      expect((loaded.error as { code?: string }).code).toBe(GAME_MODULE_MANIFEST_INVALID);
    });

    and(/^错误信息应提到 protocol 与种类不匹配$/, () => {
      expect(String((loaded.error as Error).message)).toContain("与种类");
    });
  });

  test("清单是 JSON null 必须给出明确错误", ({ given, when, then, and }) => {
    let loaded: { error?: unknown } = {};

    given(/^一个内容为 null 的 module\.json$/, () => {
      loaded = loadFromTemp("null-manifest", "null");
    });

    when(/^加载该目录的游戏模组$/, () => {
      expect(loaded).toBeDefined();
    });

    then(/^抛出错误码 E_GAME_MODULE_MANIFEST_INVALID$/, () => {
      expect(loaded.error).toBeInstanceOf(Error);
      expect((loaded.error as { code?: string }).code).toBe(GAME_MODULE_MANIFEST_INVALID);
    });

    and(/^错误信息应提到清单必须是 JSON 对象$/, () => {
      expect(String((loaded.error as Error).message)).toContain("JSON 对象");
    });
  });

  test("内容文件 src/module.json 被合并进定义", ({ given, when, then }) => {
    let content: Record<string, unknown> = {};
    let merged: { page?: { panels?: unknown[] } } | undefined;

    given(/^读取 game-ui-home 的内容文件$/, () => {
      const p = path.join(repoRoot, "game-modules", "game-ui-home", "src", "module.json");
      content = JSON.parse(fs.readFileSync(p, "utf8"));
    });

    when(/^加载游戏模组$/, () => {
      const registry = loadGameModules([path.join(repoRoot, "game-modules")]);
      const found = registry.byKind("game.page").find((m) => m.id === "game-ui-home");
      merged = (found?.definition ?? undefined) as { page?: { panels?: unknown[] } } | undefined;
    });

    then(/^合并后的定义应含 page.panels 三项$/, () => {
      expect(content.page).toBeTruthy();
      expect(merged?.page?.panels).toHaveLength(3);
    });
  });

  test("game-ui-home 声明为 page 种类", ({ given, when, then, and }) => {
    given(/^读取 game-ui-home 的 module.json$/, () => {
      manifest = JSON.parse(
        fs.readFileSync(
          path.join(repoRoot, "game-modules", "game-ui-home", "module.json"),
          "utf8"
        )
      ) as Record<string, unknown>;
    });

    when(/^校验声明$/, () => {
      expect(manifest.id).toBe("game-ui-home");
    });

    then(/^kind 应为 game\.page$/, () => {
      expect(manifest.kind).toBe("game.page");
    });

    and(/^protocol 应为 gm-game-protocol-page$/, () => {
      expect(manifest.protocol).toBe("gm-game-protocol-page");
    });
  });
});
