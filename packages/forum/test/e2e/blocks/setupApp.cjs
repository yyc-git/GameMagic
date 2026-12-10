/**
 * Block: setupApp
 *
 * 直接在浏览器中设置论坛状态（无需真实登录校验）：
 *   1. 打开首页加载应用
 *   2. 直接读取现成标签（集合 ACL 已开放 read，跨会话可见）
 *      —— 若为空（首次全新环境），不自行造数据，仅打印提示，由场景按自身断言处理
 *   3. 通过 __FORUM_STORE__ 注入登录态 auth/setUser（默认 admin，论坛唯一管理员）
 *
 * 参数：
 *   username - 用户名（默认 'admin'）
 *
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

module.exports = {
  name: 'setupApp',
  deps: ['browser'],

  async run(ctx, params) {
    const page = ctx.page;
    const username = params.username || 'admin';
    const baseUrl = ctx.resolveUrl();

    console.log(`[setupApp] Setting up app for user "${username}"...`);

    await page.goto(baseUrl + '/', { waitUntil: 'load', timeout: 30000 });
    await helpers.sleep(3000);

    // 1) 读取现成标签（ACL 已开放，跨会话可见）
    //    首次全新环境为空属正常，不自行造数据；由场景按自身断言处理。
    const tagCount = await page.evaluate(async () => {
      const db = await window.__ENSURE_DB__();
      if (!db) return -1;
      try {
        return (await db.collection('gm_forum_tags_local').count()).total;
      } catch (e) {
        return 0;
      }
    });
    if (tagCount === 0) {
      console.log('[setupApp] tags empty (expected on fresh env; run create-gm-collections.ts --apply)');
    } else if (tagCount > 0) {
      console.log(`[setupApp] tags existing=${tagCount}`);
    } else {
      console.log('[setupApp] tags NO_DB');
    }

    // 2) 注入登录态 + 等待标签进入 store
    const result = await page.evaluate((user) => {
      const store = window.__FORUM_STORE__;
      if (!store) return 'NO_STORE';

      store.dispatch({ type: 'auth/setUser', payload: { username: user } });

      return new Promise((resolve) => {
        const checkTags = () => {
          const tags = store.getState().forum.tags.toArray();
          if (tags.length > 0) {
            resolve('READY: user=' + user + ' tags=' + tags.length);
          } else {
            setTimeout(checkTags, 500);
          }
        };
        setTimeout(() => {
          const tags = store.getState().forum.tags.toArray();
          if (tags.length > 0) {
            resolve('READY: user=' + user + ' tags=' + tags.length);
          } else {
            resolve('TIMEOUT_NO_TAGS: user=' + user);
          }
        }, 8000);
        checkTags();
      });
    }, username);

    console.log(`[setupApp] ${result}`);
    await helpers.sleep(2000);
  },
};
