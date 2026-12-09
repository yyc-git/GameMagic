/**
 * Block: createProject
 *
 * 通过新建项目面板创建一个真实项目，并等待项目卡片出现。
 *
 * 参数：player（默认 0）, name, description, timeout（默认 60000）
 * deps: ['browser']
 */

module.exports = {
  name: 'createProject',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player || 0;
    const timeout = params.timeout || 60000;
    const name = params.name;
    const description = params.description;
    const page = ctx.pages[player];

    if (!name || !description) {
      throw new Error('createProject block requires "name" and "description" parameters');
    }

    await page.getByPlaceholder('项目名').fill(name);
    await page.getByPlaceholder('项目描述').fill(description);
    await page.getByRole('button', { name: '提交' }).click();

    await page.getByText(new RegExp(`已创建项目`)).waitFor({ state: 'visible', timeout });
    await page.locator('.project').first().waitFor({ state: 'visible', timeout });

    console.log(`[createProject] created "${name}"`);
  }
};
