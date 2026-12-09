/**
 * E2E 积木式组合测试 Runner（GameMagic 版）
 *
 * 与 GTS-Play 的 test/e2e/e2e-runner.cjs 同一套框架：委托给共享
 * e2e-runner-lib.cjs，注入 GameMagic 专属配置。
 *
 * 用法：
 *   node test/e2e/e2e-runner.cjs <scenario.json> [--env local] [--skip-logs]
 *
 * 退出码：0（通过） / 1（失败）
 */

const path = require('path');
const { runScenario } = require('./lib/e2e-runner-lib.cjs');
const helpers = require('./e2e-helpers.cjs');

const args = process.argv.slice(2);
if (args.length < 1) {
  console.error('Usage: node e2e-runner.cjs <scenario.json> [--env local] [--skip-logs]');
  process.exit(1);
}

const envIndex = args.indexOf('--env');
const env = envIndex !== -1 && args[envIndex + 1] ? args[envIndex + 1] : 'local';
const skipLogs = args.indexOf('--skip-logs') !== -1;

(async () => {
  const exitCode = await runScenario({
    scenarioPath: path.resolve(args[0]),
    env,
    skipLogs,
    packageName: 'gamemagic',
    projectBlocksDir: path.join(__dirname, 'blocks'),
    resolveUrl: (ctx, url) => helpers.resolveUrl(ctx, url),
    runsDir: path.join(__dirname, '__runs__'),
    userDataPrefix: 'pw-gm-'
  });

  process.exit(exitCode);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
