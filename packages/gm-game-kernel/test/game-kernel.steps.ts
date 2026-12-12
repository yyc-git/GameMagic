import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
// P0-5 (red): the game kernel facade does not exist yet — `createGameKernel` is
// not exported by gm-kernel. This assertion is the failing proof.
import * as kernel from "../src/index";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "game-kernel.feature"));

const repoRoot = path.resolve(__dirname, "../../..");

interface KernelLike {
  init(gameModules: string[]): void | Promise<void>;
  update(): void | Promise<void>;
  logs(): { type: string; moduleId?: string }[];
}

let gameKernel: KernelLike;
let moduleId = "";
let initRan = false;
let updateRuns = 0;

defineFeature(feature, (test) => {
  test("内核能加载游戏模组并跑一帧", ({ given, when, then, and }) => {
    given(/^有一个游戏模组 ([\w-]+)$/, (id: string) => {
      moduleId = id;
      const dir = path.join(repoRoot, "game-modules", id);
      expect(fs.existsSync(path.join(dir, "module.json"))).toBe(true);
      // The kernel must expose a game entrypoint that loads game-modules.
      const create = (kernel as unknown as {
        createGameKernel?: (...args: unknown[]) => KernelLike;
      }).createGameKernel;
      expect(typeof create).toBe("function");
      gameKernel = create!({ moduleRoots: [path.join(repoRoot, "game-modules")] });
      expect(gameKernel).toBeTruthy();
    });

    when(/^内核 init$/, async () => {
      await gameKernel.init([moduleId]);
      initRan = true;
    });

    and(/^内核 update 一帧$/, async () => {
      await gameKernel.update();
      updateRuns += 1;
    });

    then(/^内核应记录 init 已执行$/, () => {
      expect(initRan).toBe(true);
      const types = gameKernel.logs().map((entry) => entry.type);
      expect(types).toContain("init");
    });

    and(/^内核应记录 update 已执行一次$/, () => {
      expect(updateRuns).toBe(1);
      const updates = gameKernel.logs().filter((entry) => entry.type === "update");
      expect(updates).toHaveLength(1);
    });
  });
});
