/**
 * Block: waitText
 *
 * 等待页面 body 内包含指定文本（自动忽略空格）。
 *
 * 参数：player, text, exactText（默认 false）, timeout（默认 30000）
 * deps: ['browser']
 */

const { spacedRegexPattern } = require('../e2e-helpers.cjs');

module.exports = {
  name: 'waitText',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player;
    const text = params.text;
    const exactText = params.exactText || false;
    const timeout = params.timeout || 30000;
    const page = ctx.pages[player];
    const label = `P${player + 1}`;

    if (!text) {
      throw new Error('waitText block requires "text" parameter');
    }

    let pattern = spacedRegexPattern(text);
    if (exactText) {
      pattern = '^' + pattern + '$';
    }

    await page.waitForFunction((p) => new RegExp(p).test(document.body.innerText), pattern, {
      timeout
    });
    console.log(`[waitText] ${label} text "${text}" appeared`);
  }
};
