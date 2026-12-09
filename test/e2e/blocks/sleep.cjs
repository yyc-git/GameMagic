/**
 * Block: sleep
 *
 * 等待指定毫秒数。
 *
 * 参数：ms
 * deps: []
 */

module.exports = {
  name: 'sleep',
  deps: [],

  async run(_ctx, params) {
    const ms = params.ms || 1000;
    await new Promise((r) => setTimeout(r, ms));
    console.log(`[sleep] ${ms}ms`);
  }
};
