/**
 * Block: click
 *
 * 点击页面元素（按文本或 CSS 选择器）。
 *
 * 参数：player, text?, selector?, exactText?, timeout, retryOnDisabled, retryDelay
 * deps: ['browser']
 */

const { spacedRegexPattern } = require('../e2e-helpers.cjs');

module.exports = {
  name: 'click',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player;
    const timeout = params.timeout || 10000;
    const text = params.text;
    const selector = params.selector;
    const exactText = params.exactText || false;
    const retryOnDisabled = params.retryOnDisabled || false;
    const retryDelay = params.retryDelay || 5000;

    if (!text && !selector) {
      throw new Error('click block requires either "text" or "selector" parameter');
    }

    const page = ctx.pages[player];
    const label = `P${player + 1}`;

    if (text) {
      const pattern = spacedRegexPattern(text);
      let el;
      if (exactText) {
        try {
          el = page.getByText(new RegExp(`^${pattern}$`)).first();
          await el.waitFor({ state: 'visible', timeout });
        } catch {
          el = page.locator('button').filter({ hasText: new RegExp(`^${pattern}$`) }).first();
          await el.waitFor({ state: 'visible', timeout });
        }
      } else {
        try {
          el = page.locator('button').filter({ hasText: new RegExp(pattern) }).first();
          await el.waitFor({ state: 'visible', timeout });
        } catch {
          el = page.getByText(new RegExp(pattern)).first();
          await el.waitFor({ state: 'visible', timeout });
        }
      }

      const disabled = await el.getAttribute('disabled').catch(() => null);
      if (disabled !== null) {
        console.log(`[click] ${label} "${text}" disabled, waiting ${retryDelay}ms and retrying...`);
        await new Promise((r) => setTimeout(r, retryDelay));
        const disabledAgain = await el.getAttribute('disabled').catch(() => null);
        if (disabledAgain !== null) {
          if (retryOnDisabled) {
            throw new Error(`"${text}" still disabled after retry`);
          }
          throw new Error(`"${text}" still disabled after default retry`);
        }
        await el.click({ force: true });
      } else {
        try {
          await el.click();
        } catch {
          await el.click({ force: true });
        }
      }
      console.log(`[click] ${label} clicked "${text}"`);
    } else if (selector) {
      await page.click(selector, { timeout });
      console.log(`[click] ${label} clicked selector "${selector}"`);
    }
  }
};
