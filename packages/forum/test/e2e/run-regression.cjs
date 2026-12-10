/**
 * 论坛批量回归入口（薄封装）
 *
 * 框架实现只有一份：@gts/e2e-core/run-regression.cjs（改那里所有项目同时生效）。
 * 这里只注入论坛包的位置参数。
 *
 *   yarn workspace gm-forum e2e:regression
 *   node test/e2e/run-regression.cjs --scenarios gm-forum-smoke
 */
const path = require("path");
const { spawnSync } = require("child_process");

const CORE = require.resolve("@gts/e2e-core/run-regression.cjs");
const here = __dirname;

const passthrough = process.argv.slice(2);
const injected = [
  "--scenarios-dir", path.join(here, "scenarios"),
  "--runner", path.join(here, "e2e-runner.cjs"),
  // cwd 指向 packages/forum（runner 的工作目录）
  "--cwd", path.resolve(here, "..", ".."),
  // 论坛预览/回归端口段 43210-43219（避让 GameMagic 43200-43209）；跑前跑后都清理
  "--teardown-ports", "43210-43219",
  ...passthrough
];

const r = spawnSync(process.execPath, [CORE, ...injected], { stdio: "inherit", cwd: here });
process.exit(r.status === null ? 1 : r.status);
