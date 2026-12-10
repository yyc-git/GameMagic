/**
 * Block: fillInput
 *
 * 填充输入框/文本区（使用 Playwright 原生方法）
 *
 * 参数：
 *   placeholder - 输入框的 placeholder 文本（用于定位）
 *   value       - 要填入的值
 *   isTextarea  - 是否是 textarea（默认 false）
 *
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

module.exports = {
  name: 'fillInput',
  deps: ['browser'],

  async run(ctx, params) {
    const page = ctx.page;
    const placeholder = params.placeholder;
    const value = params.value;
    const isTextarea = params.isTextarea || false;

    if (!placeholder || value === undefined) {
      throw new Error('fillInput requires "placeholder" and "value"');
    }

    if (isTextarea) {
      const ta = page.locator(`textarea[placeholder*="${placeholder}"]`);
      const count = await ta.count();
      if (count === 0) {
        console.log(`[fillInput] No textarea with placeholder "${placeholder}", trying all textareas`);
        const allTas = page.locator('textarea');
        const allCount = await allTas.count();
        if (allCount > 0) {
          await allTas.first().fill(value);
          console.log(`[fillInput] Filled textarea #0 with value`);
        } else {
          throw new Error(`No textarea found`);
        }
      } else {
        await ta.first().fill(value);
        console.log(`[fillInput] Filled textarea with placeholder "${placeholder}"`);
      }
    } else {
      const input = page.locator(`input[placeholder*="${placeholder}"]`);
      const count = await input.count();
      if (count === 0) {
        console.log(`[fillInput] No input with placeholder "${placeholder}"`);
        // Try finding by Ant Design class
        const antInput = page.locator(`.ant-input[placeholder*="${placeholder}"]`);
        const antCount = await antInput.count();
        if (antCount > 0) {
          await antInput.first().fill(value);
          console.log(`[fillInput] Filled ant-input with "${placeholder}"`);
        } else {
          throw new Error(`Could not find input with placeholder "${placeholder}"`);
        }
      } else {
        await input.first().fill(value);
        console.log(`[fillInput] Filled input "${placeholder}"`);
      }
    }
  },
};
