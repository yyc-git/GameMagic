import * as os from "node:os";
import { spawnHermes, hermesStatus, HARD_DEADLINE_GRACE_MS } from "../src/hermes";

/**
 * 2026-12-09 M 阶段实测：真实 hermes 跑完（手动 24s 成功）后，平台侧
 * `hermes.run` 仍卡了 20 分钟不返回，事件流停在 ai.run.started。
 *
 * 根因方向：`spawnHermes` 只靠 `child.on("exit")` 收尾。如果子进程把 stdio /
 * 进程树交给孙进程，或 taskkill 在受保护二进制上失败，exit 事件可能永不触发，
 * Promise 永不 resolve —— 软超时 timer 已经 killTree 了也没用。
 *
 * 修法：加硬 deadline（软超时 + HARD_DEADLINE_GRACE_MS）作为兜底，
 * 到点无条件 finish()。下面两条测试锁死该行为。
 */
describe("spawnHermes 硬 deadline（不依赖 exit 事件）", () => {
  it("命令永不退出时，仍在硬 deadline 内返回 timedOut", async () => {
    const softTimeoutMs = 500;
    const started = Date.now();
    const outcome = await spawnHermes(
      { cmd: process.execPath, args: ["-e", "setInterval(() => {}, 1000)"] },
      os.tmpdir(),
      softTimeoutMs
    );
    const elapsed = Date.now() - started;
    // 上限 = 软超时 + 宽限 + 宽松余量
    expect(outcome.timedOut).toBe(true);
    expect(elapsed).toBeLessThan(softTimeoutMs + HARD_DEADLINE_GRACE_MS + 4000);
    // 兜底路径会留下原因，便于事后归因
    if (outcome.exitCode === null) {
      expect(outcome.stderr).toContain("hard deadline");
    }
  }, 20000);
  });

describe("hermesStatus 缓存（sys.health 不再被 spawnSync 阻塞）", () => {
  it("第二次调用显著快于第一次", () => {
    const t0 = Date.now();
    hermesStatus();
    const first = Date.now() - t0;
    const t1 = Date.now();
    hermesStatus();
    const second = Date.now() - t1;
    // 缓存命中：第二次应远小于第一次（首次含 spawnSync ~几秒）
    expect(second).toBeLessThan(Math.max(20, first / 2));
  }, 30000);
});
