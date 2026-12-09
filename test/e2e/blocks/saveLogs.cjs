/**
 * Block: saveLogs
 *
 * 保存控制台日志（及可选截图）到当前 run bundle。
 * 与 GTS-Play 的 saveLogs 积木一致，委托给 helpers.saveE2EData。
 *
 * 参数：label, player?（指定则额外截该玩家图）
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

module.exports = {
  name: 'saveLogs',
  deps: ['browser'],

  async run(ctx, params) {
    const label = params.label || 'e2e-save';
    const player = params.player;
    const opts = {};

    if (player !== undefined && player >= 0 && player < ctx.pages.length) {
      try {
        const screenshot = await ctx.pages[player].screenshot({ type: 'png' });
        opts.screenshots = [screenshot];
      } catch (e) {
        console.warn(`[saveLogs] Screenshot P${player + 1} failed: ${e.message}`);
      }
    }

    helpers.saveE2EData(ctx.consoleLogs || [], label, { ...opts, runDir: ctx.runDir });
    console.log(`[saveLogs] Saved logs for "${label}"`);
  }
};
