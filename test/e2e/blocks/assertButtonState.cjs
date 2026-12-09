/**
 * Block: assertButtonState
 *
 * 断言按钮启用或禁用。
 *
 * 参数：player, text, enabled（默认 true）, timeout（默认 5000）
 * deps: ['browser']
 */

const { spacedRegexPattern } = require('../e2e-helpers.cjs');

module.exports = {
  name: 'assertButtonState',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player;
    const text = params.text;
    const enabled = params.enabled !== false;
    const timeout = params.timeout || 5000;

    if (player === undefined || player === null) {
      throw new Error('[assertButtonState] "player" parameter is required');
    }
    if (!text) {
      throw new Error('[assertButtonState] "text" parameter is required');
    }

    const page = ctx.pages[player];
    const label = `P${player + 1}`;
    const pattern = spacedRegexPattern(text);

    try {
      await page.waitForFunction(
        ({ pattern, enabled }) => {
          const regex = new RegExp(pattern);
          const buttons = document.querySelectorAll('button');
          for (const btn of buttons) {
            const btnText = btn.textContent.replace(/\s+/g, '');
            if (regex.test(btnText)) {
              const isDisabled = btn.getAttribute('disabled') !== null;
              return enabled ? !isDisabled : isDisabled;
            }
          }
          return false;
        },
        { pattern, enabled },
        { timeout }
      );
      console.log(`[assertButtonState] ${label} "${text}" ${enabled ? 'enabled' : 'disabled'} ✅`);
    } catch {
      throw new Error(
        `[assertButtonState] ${label} "${text}" should be ${
          enabled ? 'enabled' : 'disabled'
        } but condition not met within ${timeout}ms`
      );
    }
  }
};
