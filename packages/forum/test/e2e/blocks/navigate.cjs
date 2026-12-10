/**
 * Block: navigate
 *
 * 导航到论坛指定页面路径。
 * URL 由 runner 注入的 ctx.resolveUrl 解析（论坛本地地址 http://localhost:8094）。
 *
 * 参数：
 *   path  - 路径（如 "/post/new"）
 *   url   - 完整 URL（可选，覆盖默认 base url）
 *
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

module.exports = {
  name: 'navigate',
  deps: ['browser'],

  async run(ctx, params) {
    const page = ctx.page;
    const baseUrl = ctx.resolveUrl(params.url);
    const url = params.path ? baseUrl + params.path : baseUrl;
    console.log(`[navigate] Going to ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await helpers.sleep(2000);
  },
};
