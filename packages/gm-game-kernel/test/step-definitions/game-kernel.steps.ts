import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
// P0-5 (red): the game kernel facade does not exist yet — `createGameKernel` is
// not exported by gm-kernel. This assertion is the failing proof.
import * as kernel from "../../src/index";

const feature = loadFeature(path.join(__dirname, "..", "features", "game-kernel.feature"));

const repoRoot = path.resolve(__dirname, "../../../..");

interface KernelLike {
  init(gameModules?: string[]): void | Promise<void>;
  update(dt?: number): void | Promise<void>;
  render(): void | Promise<void>;
  frame(dt?: number): void | Promise<void>;
  logs(): { type: string; moduleId?: string }[];
}

type GameModuleLike = {
  kind: string;
  id: string;
  init?(ctx: { moduleId: string; dt: number }): void;
  update?(dt: number, ctx: { moduleId: string; dt: number }): void;
  render?(ctx: { moduleId: string; dt: number }): void;
};

let gameKernel: KernelLike;
let customKernel: KernelLike;
let moduleId = "";
let initRan = false;
let updateCalls = 0;
let renderCalls = 0;
let afterUpdates = 0;
let initOrder: string[] = [];
let frameError: unknown;

function createKernel(options: { moduleRoots?: string[]; modules?: GameModuleLike[] }): KernelLike {
  const create = (kernel as unknown as {
    createGameKernel?: (...args: unknown[]) => KernelLike;
  }).createGameKernel;
  expect(typeof create).toBe("function");
  return create!(options);
}

defineFeature(feature, (test) => {
  test("内核能加载游戏模组并初始化", ({ given, when, then }) => {
    given(/^有一个游戏模组 ([\w-]+)$/, (id: string) => {
      moduleId = id;
      const dir = path.join(repoRoot, "game-modules", id);
      expect(fs.existsSync(path.join(dir, "module.json"))).toBe(true);
      // The kernel must expose a game entrypoint that loads game-modules.
      gameKernel = createKernel({ moduleRoots: [path.join(repoRoot, "game-modules")] });
      expect(gameKernel).toBeTruthy();
    });

    when(/^内核 init$/, async () => {
      await gameKernel.init([moduleId]);
      initRan = true;
    });

    then(/^内核应记录 init 已执行$/, () => {
      expect(initRan).toBe(true);
      const types = gameKernel.logs().map((entry) => entry.type);
      expect(types).toContain("init");
    });
  });

  test("内核按帧驱动 logic.update 与 page.render", ({ given, when, then, and }) => {
    given(/^内核装载了 game\.logic 与 game\.page 测试模组$/, () => {
      updateCalls = 0;
      renderCalls = 0;
      const logicMod: GameModuleLike = {
        kind: "game.logic",
        id: "logic-probe",
        update() {
          updateCalls += 1;
        }
      };
      const pageMod: GameModuleLike = {
        kind: "game.page",
        id: "page-probe",
        render() {
          renderCalls += 1;
        }
      };
      customKernel = createKernel({ modules: [logicMod, pageMod] });
      customKernel.init();
      // init mounts page modules, so only count renders from the frame.
      renderCalls = 0;
    });

    when(/^内核 frame 一帧$/, () => {
      frameError = undefined;
      try {
        customKernel.frame(16);
      } catch (err) {
        frameError = err;
      }
    });

    then(/^logic 的 update 应被调用一次$/, () => {
      expect(frameError).toBeUndefined();
      expect(updateCalls).toBe(1);
      const updates = customKernel.logs().filter((entry) => entry.type === "update");
      expect(updates).toHaveLength(1);
    });

    and(/^page 的 render 应被调用一次$/, () => {
      expect(renderCalls).toBe(1);
    });
  });

  test("内核按注册顺序 init", ({ given, when, then }) => {
    given(/^内核装载了测试模组 "([^"]+)" "([^"]+)"$/, (first: string, second: string) => {
      initOrder = [];
      const make = (id: string): GameModuleLike => ({
        kind: "game.logic",
        id,
        init() {
          initOrder.push(id);
        }
      });
      customKernel = createKernel({ modules: [make(first), make(second)] });
    });

    when(/^内核 init$/, () => {
      customKernel.init();
    });

    then(/^init 调用顺序应为 "([^"]+)" "([^"]+)"$/, (first: string, second: string) => {
      expect(initOrder).toEqual([first, second]);
    });
  });

  test("模组抛异常时中止本帧", ({ given, when, then, and }) => {
    given(/^内核装载了会抛异常的模组和后续模组$/, () => {
      afterUpdates = 0;
      const boom: GameModuleLike = {
        kind: "game.logic",
        id: "boom",
        update() {
          throw new Error("boom");
        }
      };
      const after: GameModuleLike = {
        kind: "game.logic",
        id: "after",
        update() {
          afterUpdates += 1;
        }
      };
      customKernel = createKernel({ modules: [boom, after] });
      customKernel.init();
    });

    when(/^内核 frame 一帧$/, () => {
      frameError = undefined;
      try {
        customKernel.frame(16);
      } catch (err) {
        frameError = err;
      }
    });

    then(/^frame 应抛出 "([^"]+)"$/, (message: string) => {
      expect(frameError).toBeInstanceOf(Error);
      expect((frameError as Error).message).toBe(message);
    });

    and(/^抛异常模组之后的模组不应被驱动$/, () => {
      // Fail-fast semantics: the frame aborts at the throwing module.
      expect(afterUpdates).toBe(0);
    });
  });
});
