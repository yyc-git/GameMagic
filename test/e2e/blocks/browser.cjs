// 委托 @gts/e2e-core/blocks/browser.cjs（G106：全项目同一套积木）
// GameMagic 默认：无头、channel=chrome（本机无 Chrome 时回退自带 chromium）
const core = require('@gts/e2e-core/blocks/browser.cjs');
module.exports = {
  ...core,
  run: (ctx, params) =>
    core.run(ctx, { headless: true, fallbackToBundled: true, ...params }),
};
