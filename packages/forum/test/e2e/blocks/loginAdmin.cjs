/**
 * Block: loginAdmin
 *
 * 通过真实登录页以 admin 身份登录。
 * 口令只从 process.env.GM_ADMIN_PASSWORD 读取 —— 禁止写死/给默认值。
 * 缺失口令时：打印 known-gap 并跳过（不判失败、不写默认口令）。
 *
 * 参数：
 *   username - 用户名（默认 'admin'）
 *
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

module.exports = {
  name: 'loginAdmin',
  deps: ['browser'],

  async run(ctx, params) {
    const page = ctx.page;
    const username = params.username || 'admin';
    const password = process.env.GM_ADMIN_PASSWORD;

    if (!password) {
      console.log('[loginAdmin] GM_ADMIN_PASSWORD 未设置 —— 跳过管理员登录（known-gap：本地 e2e 不提供口令）');
      return;
    }

    const baseUrl = ctx.resolveUrl();
    console.log(`[loginAdmin] Logging in as "${username}"...`);

    await page.goto(baseUrl + '/#/login', { waitUntil: 'load', timeout: 60000 });
    await helpers.sleep(2000);

    const inputs = page.locator('input');
    const count = await inputs.count();
    console.log(`[loginAdmin] Found ${count} inputs`);
    if (count < 2) throw new Error(`loginAdmin: expected 2 inputs, found ${count}`);

    await inputs.nth(0).fill(username);
    await inputs.nth(1).fill(password);

    const btn = page.locator('.ant-btn-primary').first();
    if (!(await btn.isVisible().catch(() => false))) {
      throw new Error('loginAdmin: login button (.ant-btn-primary) not visible');
    }
    await btn.click({ force: true });

    // 等 PBKDF2 校验（210000 迭代）与跳转
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      await helpers.sleep(1000);
      const url = page.url();
      if (!url.includes('/login')) {
        console.log(`[loginAdmin] Logged in, URL: ${url}`);
        return;
      }
    }

    throw new Error('loginAdmin: still on /login after 30s (check GM_ADMIN_PASSWORD)');
  },
};
