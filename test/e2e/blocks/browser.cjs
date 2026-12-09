/**
 * Block: browser
 *
 * 启动 Playwright chromium，创建页面上下文。
 * 与 GTS-Play 的 browser 积木保持同一形状；差异：
 *   - 使用仓库本地 playwright（不依赖全局安装）
 *   - 优先使用系统 Chrome，失败时回退到 Playwright 自带 Chromium
 *
 * 参数：
 *   players  - 玩家数量（默认 1）
 *   headless - 是否无头模式（默认 true）
 *   viewport - 视口尺寸 { width, height }
 *
 * 存入 ctx：
 *   browser, pages[], monitors[], consoleLogs
 */

const { chromium } = require('playwright');
const helpers = require('../e2e-helpers.cjs');

async function launch(viewport, headless) {
  const baseOptions = {
    headless,
    viewport,
    args: ['--no-sandbox', ...helpers.CHROME_ARGS]
  };
  try {
    const context = await chromium.launchPersistentContext(helpers.tempUserDataDir(), {
      channel: 'chrome',
      ...baseOptions
    });
    return { context, channel: 'chrome' };
  } catch (e) {
    console.log(`[browser] system chrome unavailable (${e.message.split('\n')[0]}), using bundled chromium`);
    const context = await chromium.launchPersistentContext(helpers.tempUserDataDir(), baseOptions);
    return { context, channel: 'bundled' };
  }
}

module.exports = {
  name: 'browser',
  deps: [],

  async run(ctx, params) {
    const players = params.players || 1;
    const headless = params.headless !== false;
    const viewport = params.viewport || { width: 1280, height: 900 };

    ctx.consoleLogs = [];

    helpers.killPlaywrightChrome();

    const { context, channel } = await launch(viewport, headless);
    ctx.persistentContext = context;
    ctx.browser = true;

    const labels = Array.from({ length: players }, (_, i) => `P${i + 1}`);
    const pages = [];
    const monitors = [];
    for (let i = 0; i < players; i += 1) {
      const page = await context.newPage();
      const monitor = helpers.setupErrorMonitor(page, labels[i]);
      page.on('console', (msg) => {
        ctx.consoleLogs.push(`[${labels[i]}] ${msg.text()}`);
      });
      pages.push(page);
      monitors.push(monitor);
    }
    ctx.pages = pages;
    ctx.monitors = monitors;

    console.log(
      `[browser] Launched ${channel} chromium (headless=${headless}, players=${players}, ${viewport.width}x${viewport.height})`
    );
  }
};
