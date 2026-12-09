/**
 * Block: goto
 *
 * 打开平台首页并等待应用外壳与模组宿主就绪。
 *
 * 参数：player（默认 0）, url?, timeout（默认 60000）
 * deps: ['browser']
 */

module.exports = {
  name: 'goto',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player || 0;
    const timeout = params.timeout || 60000;
    const page = ctx.pages[player];
    const url = ctx.resolveUrl(params.url);

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    await page.waitForSelector('[data-testid="app-shell"]', { timeout });
    await page.waitForFunction(() => Boolean(window.__GM_MOD_HOST__), undefined, { timeout });
    console.log(`[goto] opened ${url}`);
  }
};
