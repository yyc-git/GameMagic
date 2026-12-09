/**
 * Block: aiAddText
 *
 * 选中项目 → 输入自然语言需求 → 匹配能力 → 确认执行 → 应用改动。
 *
 * 参数：player（默认 0）, prompt, timeout（默认 60000）
 * deps: ['browser']
 */

module.exports = {
  name: 'aiAddText',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player || 0;
    const timeout = params.timeout || 60000;
    const prompt = params.prompt;
    const page = ctx.pages[player];

    if (!prompt) {
      throw new Error('aiAddText block requires "prompt" parameter');
    }

    // 选中项目（新建后已自动选中，这里再点一次保证上下文正确）。
    await page.locator('.project').first().click();

    const aiPanel = page.locator('[data-testid="ai-panel"]');
    await aiPanel.locator('textarea').fill(prompt);
    await aiPanel.locator('button').filter({ hasText: '匹配能力' }).click();

    await page
      .locator('[data-testid="capability-proposal"]')
      .waitFor({ state: 'visible', timeout });
    await page.getByText(/已匹配能力/).first().waitFor({ state: 'visible', timeout });

    await page
      .locator('[data-testid="capability-proposal"] button')
      .filter({ hasText: '确认执行' })
      .click();

    const diffPanel = page.locator('[data-testid="diff-panel"]');
    await diffPanel.waitFor({ state: 'visible', timeout });
    await diffPanel.locator('button').filter({ hasText: '应用' }).click();

    await page.getByText(/改动已应用/).first().waitFor({ state: 'visible', timeout });
    console.log(`[aiAddText] applied prompt "${prompt}"`);
  }
};
