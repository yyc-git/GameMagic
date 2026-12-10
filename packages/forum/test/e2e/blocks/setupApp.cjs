/**
 * Block: setupApp
 *
 * 直接在浏览器中设置论坛状态（无需真实登录校验）：
 *   1. 打开首页加载应用
 *   2. 若本会话看不到任何标签（CloudBase 安全规则按匿名 uid 隔离，其他会话 seed 的标签不可见），
 *      用当前会话的 DB 句柄写入 7 个预设标签到 gm_forum_tags_local（仅 _local，允许写）
 *   3. 重载页面让 App 重新 fetchTags
 *   4. 通过 __FORUM_STORE__ 注入登录态 auth/setUser（默认 admin，论坛唯一管理员）
 *
 * 参数：
 *   username - 用户名（默认 'admin'）
 *
 * deps: ['browser']
 */

const helpers = require('../e2e-helpers.cjs');

const PRESET_TAGS = [
  { name: '公告', color: '#e06c75', description: '官方公告', sortOrder: 0, postCount: 0 },
  { name: '讨论', color: '#61afef', description: '游戏讨论', sortOrder: 1, postCount: 0 },
  { name: '攻略', color: '#98c379', description: '攻略分享', sortOrder: 2, postCount: 0 },
  { name: '展示', color: '#c678dd', description: '作品展示', sortOrder: 3, postCount: 0 },
  { name: '反馈', color: '#d19a66', description: '功能反馈', sortOrder: 4, postCount: 0 },
  { name: 'bug', color: '#be5046', description: 'Bug 报告', sortOrder: 5, postCount: 0 },
  { name: '问答', color: '#56b6c2', description: '提问回答', sortOrder: 6, postCount: 0 },
];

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

    // 1) 本会话内 seed 预设标签（仅当本会话看不到标签时）
    const seeded = await page.evaluate(async (tags) => {
      const db = await window.__ENSURE_DB__();
      if (!db) return 'NO_DB';
      const col = db.collection('gm_forum_tags_local');
      const existing = (await col.count()).total;
      if (existing > 0) return 'SKIP:existing=' + existing;
      let added = 0;
      for (const t of tags) {
        try { await col.add(t); added++; } catch (e) { /* ignore per-tag */ }
      }
      return 'SEEDED:' + added;
    }, PRESET_TAGS);
    console.log(`[setupApp] tags ${seeded}`);

    if (String(seeded).startsWith('SEEDED:')) {
      await page.reload({ waitUntil: 'load', timeout: 30000 });
      await helpers.sleep(3000);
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
