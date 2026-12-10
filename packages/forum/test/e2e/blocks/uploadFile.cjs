/**
 * Block: uploadFile
 *
 * 通过 Playwright filechooser 真实模拟文件上传（工具栏图片按钮路径）。
 *
 * 兼容两种触发方式：
 *   1. 按钮 onClick 内部调用 fileInputRef.current?.click()（本功能实现，见 ForumEditor.tsx）
 *   2. 直接点击 <input type="file"> 元素
 *
 * 参数：
 *   text     - 触发上传的按钮文本（如 "图片"）
 *   filePath - 测试文件路径（相对 e2e 运行目录，如 assets/upload-test.png）
 *   timeout  - 等待 filechooser 超时（毫秒，默认 15000）
 *
 * deps: ['browser']
 */

const fs = require('fs');
const path = require('path');

module.exports = {
  name: 'uploadFile',
  deps: ['browser'],

  async run(ctx, params) {
    const page = ctx.page;
    const text = params.text;
    const filePath = params.filePath;
    const timeout = params.timeout || 15000;

    if (!text) throw new Error('uploadFile requires "text" parameter');
    if (!filePath) throw new Error('uploadFile requires "filePath" parameter');

    let resolved = path.resolve(process.cwd(), filePath);
    if (!fs.existsSync(resolved)) {
      // 兜底：相对 test/e2e/ 解析（如 assets/upload-test.png）
      resolved = path.resolve(__dirname, '..', filePath);
    }
    if (!fs.existsSync(resolved)) {
      throw new Error(`uploadFile: file not found: ${resolved}`);
    }

    const chooserPromise = page.waitForEvent('filechooser', { timeout });

    // 优先：Playwright 原生 click 点击按钮（可信点击 → React onClick → fileInput.click() → filechooser）
    let buttonClicked = false;
    try {
      const btn = page.locator('button').filter({ hasText: text }).first();
      await btn.click({ timeout });
      buttonClicked = true;
    } catch (err) {
      console.log(`[uploadFile] button locator click failed: ${err.message.split('\n')[0]}`);
    }

    if (!buttonClicked) {
      // 兜底：直接点击页面上第一个 file input
      console.log('[uploadFile] falling back to direct input[type=file] click');
      await page.locator('input[type="file"]').first().click({ timeout });
    }

    const chooser = await chooserPromise;
    await chooser.setFiles(resolved);
    console.log(`[uploadFile] uploaded: ${resolved}`);
    return `uploaded: ${resolved}`;
  },
};
