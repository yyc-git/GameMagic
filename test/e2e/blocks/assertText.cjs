/**
 * Block: assertText
 *
 * 断言文字存在或不存在。
 *
 * 参数：player, text, exists（默认 true）, timeout（默认 5000）
 * deps: ['browser']
 */

const { spacedRegexPattern } = require('../e2e-helpers.cjs');

module.exports = {
  name: 'assertText',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player;
    const text = params.text;
    const exists = params.exists !== false;
    const timeout = params.timeout || 5000;

    if (player === undefined || player === null) {
      throw new Error('[assertText] "player" parameter is required');
    }
    if (!text) {
      throw new Error('[assertText] "text" parameter is required');
    }

    const page = ctx.pages[player];
    const label = `P${player + 1}`;
    const pattern = spacedRegexPattern(text);

    if (exists) {
      try {
        await page.waitForFunction(
          (p) => new RegExp(p).test(document.body.innerText),
          pattern,
          { timeout }
        );
        console.log(`[assertText] ${label} "${text}" exists=true ✅`);
      } catch {
        throw new Error(`[assertText] ${label} "${text}" should exist but not found`);
      }
    } else {
      try {
        await page.waitForFunction(
          (p) => !new RegExp(p).test(document.body.innerText),
          pattern,
          { timeout }
        );
        console.log(`[assertText] ${label} "${text}" exists=false ✅`);
      } catch {
        throw new Error(`[assertText] ${label} "${text}" should NOT exist but found`);
      }
    }
  }
};
