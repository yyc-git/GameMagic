/**
 * Block: screenshot
 *
 * 截图并保存到当前 run bundle 的 screenshots/ 目录。
 *
 * 参数：player, label
 * deps: ['browser']
 */

const path = require('path');
const fs = require('fs');

module.exports = {
  name: 'screenshot',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player;
    const label = params.label;
    const page = ctx.pages[player];
    const pLabel = `P${player + 1}`;

    if (!label) {
      throw new Error('screenshot block requires "label" parameter');
    }
    if (!ctx.screenshotsDir) {
      throw new Error('screenshot block requires ctx.screenshotsDir (run bundle not initialized)');
    }

    fs.mkdirSync(ctx.screenshotsDir, { recursive: true });
    const filename = `e2e-${label}-${Date.now()}.png`;
    const filepath = path.join(ctx.screenshotsDir, filename);
    await page.screenshot({ path: filepath, fullPage: false });
    console.log(`[screenshot] ${pLabel} saved ${filepath}`);
  }
};
