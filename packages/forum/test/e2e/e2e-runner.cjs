/**
 * E2E 积木式组合测试 Runner（论坛版 — 薄封装）
 *
 * 框架实现只有一份：@gts/e2e-core/e2e-runner-lib.cjs（改那里所有项目同时生效）。
 * 这里只注入论坛专属配置。
 *
 * 用法：
 *   node test/e2e/e2e-runner.cjs <scenario.json> [--env local] [--skip-logs]
 *
 * 退出码：0（通过） / 1（失败）
 */

const path = require('path');
const { runScenario } = require('./lib/e2e-runner-lib.cjs');

const args = process.argv.slice(2);
if (args.length < 1) {
  console.error('Usage: node e2e-runner.cjs <scenario.json> [--env local] [--skip-logs]');
  process.exit(1);
}

const envIndex = args.indexOf('--env');
const env = envIndex !== -1 && args[envIndex + 1] ? args[envIndex + 1] : 'local';
const skipLogs = args.indexOf('--skip-logs') !== -1;

// 论坛本地预览服务（webpack-dev-server），端口 8094；BASE_PATH 为空串（D13）。
const FORUM_BASE_URL = process.env.GM_FORUM_BASE_URL || 'http://localhost:8094';

(async () => {
  const exitCode = await runScenario({
    scenarioPath: path.resolve(args[0]),
    env,
    skipLogs,
    packageName: 'gm-forum',
    projectBlocksDir: path.join(__dirname, 'blocks'),
    resolveUrl: (_ctx, url) => url || FORUM_BASE_URL,
    runsDir: path.join(__dirname, '__runs__'),
    userDataPrefix: 'pw-gmf-',
  });

  process.exit(exitCode);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
