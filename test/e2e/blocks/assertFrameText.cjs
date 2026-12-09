/**
 * Block: assertFrameText
 *
 * 断言运行预览 iframe 的正文包含指定文本。
 *
 * 参数：player（默认 0）, text, selector（默认 body）, timeout（默认 60000）
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

module.exports = {
  name: 'assertFrameText',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player || 0;
    const text = params.text;
    const selector = params.selector || 'body';
    const timeout = params.timeout || 60000;
    const page = ctx.pages[player];

    if (!text) {
      throw new Error('assertFrameText block requires "text" parameter');
    }

    const frame = page.frameLocator('iframe[title="运行预览"]');
    const target = frame.locator(selector);
    const start = Date.now();
    let lastText = '';

    while (Date.now() - start < timeout) {
      try {
        lastText = await target.innerText();
        if (lastText.includes(text)) {
          console.log(`[assertFrameText] "${text}" found in run preview ✅`);
          return;
        }
      } catch {
        // iframe 尚未加载完成，继续重试
      }
      await helpers.sleep(500);
    }

    throw new Error(
      `[assertFrameText] "${text}" not found in run preview (timeout=${timeout}ms). Last body: ${lastText.slice(
        0,
        400
      )}`
    );
  }
};
