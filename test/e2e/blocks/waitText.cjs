// 委托 @gts/e2e-core/blocks/waitText.cjs（G106：全项目同一套积木）
// GameMagic 默认：空格归一匹配
const core = require('@gts/e2e-core/blocks/waitText.cjs');
module.exports = {
  ...core,
  run: (ctx, params) => core.run(ctx, { ...params, spaceNormalize: true }),
};
