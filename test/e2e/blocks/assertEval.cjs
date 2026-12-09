/**
 * Block: assertEval
 *
 * 断言 JS 表达式结果为真（支持重试直到超时）。
 *
 * 参数：player, fn, message, timeout（默认 15000）
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

module.exports = {
  name: 'assertEval',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player;
    const fn = params.fn;
    const message = params.message || '断言失败';
    const timeout = params.timeout || 15000;

    if (player === undefined || player === null) {
      throw new Error('[assertEval] "player" parameter is required');
    }
    if (!fn) {
      throw new Error('[assertEval] "fn" parameter is required');
    }

    const page = ctx.pages[player];
    const label = `P${player + 1}`;
    const startTime = Date.now();
    let lastResult = null;

    while (Date.now() - startTime < timeout) {
      try {
        lastResult = await page.evaluate(fn);
        if (lastResult) {
          console.log(`[assertEval] ${label} ${fn} ✅`);
          return;
        }
      } catch (e) {
        console.log(`[assertEval] ${label} evaluate error: ${e.message}`);
        lastResult = false;
      }
      await helpers.sleep(1000);
    }

    throw new Error(`[assertEval] ${label} ${message} (fn="${fn}", timeout=${timeout}ms)`);
  }
};
