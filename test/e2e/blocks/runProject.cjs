/**
 * Block: runProject
 *
 * 点击项目卡片上的「运行」，等待运行预览 iframe 出现。
 *
 * 参数：player（默认 0）, timeout（默认 60000）
 * deps: ['browser']
 */

module.exports = {
  name: 'runProject',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player || 0;
    const timeout = params.timeout || 60000;
    const page = ctx.pages[player];

    await page
      .locator('.project')
      .first()
      .getByRole('button', { name: '运行' })
      .click();

    const iframe = page.locator('iframe[title="运行预览"]');
    await iframe.waitFor({ state: 'visible', timeout });
    console.log('[runProject] run preview iframe visible');
  }
};
