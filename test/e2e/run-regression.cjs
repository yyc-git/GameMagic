/**
 * GameMagic 批量回归入口（薄封装）
 *
 * 框架实现只有一份：@gts/e2e-core/run-regression.cjs（改那里所有项目同时生效）。
 * 这里只注入本项目的位置参数。
 *
 *   yarn e2e:regression
 *   yarn e2e:gm          （--scenarios gm-smoke）
 */
const path = require("path");
const { spawnSync } = require("child_process");

const CORE = require.resolve("@gts/e2e-core/run-regression.cjs");
const here = __dirname;

const passthrough = process.argv.slice(2);
const injected = [
  "--scenarios-dir", path.join(here, "scenarios"),
  "--runner", path.join(here, "e2e-runner.cjs"),
  "--cwd", path.resolve(here, "..", ".."),
  // 预览服务在 43200-43209 递增起；跑前跑后都清理，防残留服务污染下一次
  "--teardown-ports", "43200-43209",
  ...passthrough
];

const r = spawnSync(process.execPath, [CORE, ...injected], { stdio: "inherit", cwd: here });
process.exit(r.status === null ? 1 : r.status);
