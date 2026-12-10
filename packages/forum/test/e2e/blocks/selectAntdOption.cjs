/**
 * Block: selectAntdOption
 *
 * 选择 Ant Design Select 下拉选项
 *
 * 参数：
 *   label - 选项文本
 *   nth   - 第几个 Select（默认 0）
 *
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

module.exports = {
  name: 'selectAntdOption',
  deps: ['browser'],

  async run(ctx, params) {
    const page = ctx.page;
    const label = params.label;
    const nth = params.nth || 0;

    if (!label) throw new Error('selectAntdOption requires "label" parameter');

    // Click nth ant-select-selector to open dropdown
    const selector = page.locator('.ant-select-selector').nth(nth);
    await selector.scrollIntoViewIfNeeded();
    await helpers.sleep(300);
    await selector.click();

    // Wait for dropdown portal. Ant Design 5 renders dropdown
    // in a portal — look for ant-select-dropdown in document body.
    // Use waitForSelector first to ensure portal is in DOM.
    const dropdownSelector = '.ant-select-dropdown:not(.ant-select-dropdown-hidden)';
    await page.waitForSelector(dropdownSelector, { timeout: 5000 }).catch(() => {});
    await helpers.sleep(800);

    const dropdown = page.locator(dropdownSelector).first();
    const dropdownVisible = await dropdown.isVisible().catch(() => false);
    console.log(`[selectAntdOption] Dropdown visible: ${dropdownVisible}`);

    // Find option with matching text inside the dropdown
    const option = dropdown.locator(`.ant-select-item-option:has-text("${label}")`).first();

    // Try directly clicking even if isVisible returns false during animation
    try {
      await option.click({ timeout: 5000 });
      console.log(`[selectAntdOption] Selected "${label}"`);
    } catch (err) {
      // Debug: check all dropdown items
      const items = dropdown.locator('.ant-select-item-option, .ant-select-item');
      const itemCount = await items.count();
      console.log(`[selectAntdOption] ${itemCount} items in dropdown`);
      for (let i = 0; i < itemCount; i++) {
        const txt = await items.nth(i).textContent();
        console.log(`  Item ${i}: "${txt?.trim()}"`);
      }

      // Check for empty state
      const emptyState = dropdown.locator('.ant-empty, .ant-select-item-empty').first();
      if (await emptyState.isVisible().catch(() => false)) {
        console.log(`[selectAntdOption] Dropdown empty: "${await emptyState.textContent()}"`);
      }

      throw new Error(`Could not select option "${label}": ${err.message}`);
    }
  },
};
