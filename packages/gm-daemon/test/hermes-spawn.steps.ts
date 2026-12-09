import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { spawnHermes, hermesStatus, HARD_DEADLINE_GRACE_MS } from "../src/hermes";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "hermes-spawn.feature"));

jest.setTimeout(60000);

const savedHermesEntry = process.env.GM_HERMES_ENTRY;

afterEach(() => {
  if (savedHermesEntry === undefined) {
    delete process.env.GM_HERMES_ENTRY;
  } else {
    process.env.GM_HERMES_ENTRY = savedHermesEntry;
  }
});

defineFeature(feature, (test) => {
  test("命令永不退出时仍在硬 deadline 内返回 timedOut", ({ given, when, then, and }) => {
    const softTimeoutMs = 500;
    let started = 0;
    let elapsed = 0;
    let outcome: Awaited<ReturnType<typeof spawnHermes>> | null = null;

    given(/^一个永不退出的子进程命令$/, () => {
      expect(process.execPath).toBeTruthy();
    });

    when(/^以 softTimeout (\d+)ms 调用 spawnHermes$/, async (timeoutText: string) => {
      const timeoutMs = Number(timeoutText);
      started = Date.now();
      outcome = await spawnHermes(
        { cmd: process.execPath, args: ["-e", "setInterval(() => {}, 1000)"] },
        os.tmpdir(),
        timeoutMs
      );
      elapsed = Date.now() - started;
    });

    then(/^应返回 timedOut$/, () => {
      expect(outcome?.timedOut).toBe(true);
    });

    and(/^耗时应在软超时加宽限加余量之内$/, () => {
      expect(elapsed).toBeLessThan(softTimeoutMs + HARD_DEADLINE_GRACE_MS + 4000);
    });

    and(/^兜底路径应留下 hard deadline 原因$/, () => {
      if (outcome?.exitCode === null) {
        expect(outcome.stderr).toContain("hard deadline");
      }
    });
  });

  test("hermesStatus 第二次调用显著快于第一次", ({ given, when, then }) => {
    let first = 0;
    let second = 0;

    given(/^hermes 状态缓存为空$/, () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-hermes-status-"));
      const entry = path.join(dir, "hermes.cjs");
      fs.writeFileSync(entry, "process.stdout.write('1.2.3');\n", "utf8");
      process.env.GM_HERMES_ENTRY = entry;
      expect(typeof hermesStatus).toBe("function");
    });

    when(/^连续调用两次 hermesStatus$/, () => {
      const t0 = Date.now();
      hermesStatus();
      first = Date.now() - t0;
      const t1 = Date.now();
      hermesStatus();
      second = Date.now() - t1;
    });

    then(/^第二次应显著快于第一次$/, () => {
      expect(second).toBeLessThan(Math.max(20, first / 2));
    });
  });
});
