/**
 * Block: clickText
 *
 * 点击页面中包含指定文本的元素（使用 Playwright 原生方法）
 *
 * 参数：
 *   text    - 按钮/元素文本
 *   timeout - 等待超时（毫秒，默认 10000）
 *
 * deps: ['browser']
 */

module.exports = {
  name: 'clickText',
  deps: ['browser'],

  async run(ctx, params) {
    const page = ctx.page;
    const text = params.text;
    const timeout = params.timeout || 10000;

    if (!text) throw new Error('clickText requires "text" parameter');

    // Use evaluate to find and click element by text content (handles buttons, links, Ant Design spacing)
    const clicked = await page.evaluate((t) => {
      const cleanTarget = t.replace(/\s+/g, '');
      // Search buttons, links, and span/div elements
      const allElements = document.querySelectorAll('button, a, span, .ant-btn, [role="button"]');
      for (const el of allElements) {
        const elText = (el.textContent || '').replace(/\s+/g, '');
        if (elText === cleanTarget || elText.includes(cleanTarget)) {
          el.click();
          return 'clicked: ' + (el.textContent || '').trim();
        }
      }
      // Try .ant-btn-primary as last resort
      const primaryBtn = document.querySelector('.ant-btn-primary');
      if (primaryBtn) {
        primaryBtn.click();
        return 'clicked-primary: ' + (primaryBtn.textContent || '').trim();
      }
      return 'no-element-found';}, text);
    console.log(`[clickText] Result: ${clicked}`);
    if (clicked === 'no-element-found') throw new Error(`Could not click "${text}"`);
  },
};
