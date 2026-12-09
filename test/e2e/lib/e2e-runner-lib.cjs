/**
 * E2E 积木式组合测试 Runner — 共享库
 *
 * 按 JSON 场景文件定义的 blocks 顺序执行 E2E 测试。
 * 以 export 模式导出 runScenario(config) 函数，供各项目薄封装调用。
 *
 * 每次运行产物落在 <runsDir>/<runId>/（见 run-bundle.cjs），旧 __logs__/screenshots 不再写入。
 *
 * 用法（项目薄封装）：
 *   const { runScenario } = require('path/to/e2e-runner-lib.cjs');
 *   runScenario({
 *     scenarioPath: 'path/to/scenario.json',
 *     env: 'local',
 *     packageName: 'frontend',
 *     projectBlocksDir: path.join(__dirname, 'blocks'),
 *     resolveUrl: (ctx, url) => helpers.resolveUrl(ctx, url),
 *     runsDir: path.join(__dirname, '__runs__'),
 *     userDataPrefix: 'pw-forum-',
 *   });
 *
 * config 字段：
 *   scenarioPath     - 场景 JSON 文件的绝对路径
 *   env              - 环境标识（local / scf 等）
 *   packageName      - 包名（写入 meta.package）
 *   projectBlocksDir - 项目 blocks 目录路径（优先搜索）
 *   resolveUrl(ctx, url?) - 解析项目 URL 的函数，必须有
 *   runsDir          - run bundle 根目录（必填）
 *   userDataPrefix   - 浏览器临时目录标签（如 'pw-forum-'）
 *
 * 退出码：0（通过） / 1（失败）
 */

const path = require('path');
const fs = require('fs');
const {
  SCHEMA_VERSION,
  sha256Buffer,
  createRunDir,
  writeMeta,
  writeArtifact,
  finalizeRun,
} = require('./run-bundle.cjs');

/**
 * 搜索 block 文件：项目目录优先 → 共享目录兜底
 */
function resolveBlockPath(type, projectBlocksDir, sharedBlocksDir) {
  // 1. 项目 blocks 目录优先
  if (projectBlocksDir) {
    const projectPath = path.join(projectBlocksDir, `${type}.cjs`);
    if (fs.existsSync(projectPath)) {
      return projectPath;
    }
  }
  // 2. 共享 blocks 目录兜底
  const sharedPath = path.join(sharedBlocksDir, `${type}.cjs`);
  if (fs.existsSync(sharedPath)) {
    return sharedPath;
  }
  return null;
}

async function closeBrowsers(ctx) {
  if (ctx.separate && ctx.browserContexts) {
    console.log('[cleanup] Closing separate browsers...');
    for (let i = 0; i < ctx.browserContexts.length; i++) {
      try { await ctx.browserContexts[i].close(); } catch (e) { /* ignore */ }
    }
  } else if (ctx.persistentContext) {
    try { await ctx.persistentContext.close(); } catch (e) { /* ignore */ }
  }
}

/**
 * 运行场景
 * @param {object} config
 * @returns {Promise<number>} 退出码（0=通过, 1=失败）
 */
async function runScenario(config) {
  const {
    scenarioPath,
    env,
    packageName,
    projectBlocksDir,
    resolveUrl,
    runsDir,
    userDataPrefix,
    skipLogs = false,
    metaExtra = null,
  } = config;

  // ---- 参数验证 ----
  if (!scenarioPath) {
    console.error('[runScenario] missing required config: scenarioPath');
    return 1;
  }
  if (!fs.existsSync(scenarioPath)) {
    console.error(`[runScenario] Scenario file not found: ${scenarioPath}`);
    return 1;
  }
  if (typeof resolveUrl !== 'function') {
    console.error('[runScenario] missing required config: resolveUrl (function)');
    return 1;
  }
  if (!packageName) {
    console.error('[runScenario] missing required config: packageName');
    return 1;
  }
  if (!runsDir) {
    console.error('[runScenario] missing required config: runsDir');
    return 1;
  }

  const sharedBlocksDir = path.join(__dirname, 'blocks');

  // ---- 建 run bundle ----
  const scenarioBuf = fs.readFileSync(scenarioPath);
  const scenarioSha = sha256Buffer(scenarioBuf);
  const scenario = JSON.parse(scenarioBuf.toString('utf8'));
  const { runId, runDir } = createRunDir(runsDir, scenarioPath);
  fs.writeFileSync(path.join(runDir, 'scenario.json'), scenarioBuf);

  const startedAt = new Date().toISOString();
  const total = scenario.blocks.length;
  const meta = {
    schemaVersion: SCHEMA_VERSION,
    runId,
    package: packageName,
    scenario: {
      sourcePath: path.resolve(scenarioPath),
      sha256: scenarioSha,
      copy: 'scenario.json',
    },
    url: null,
    startedAt,
    endedAt: null,
    status: 'running',
    exitCode: null,
    result: { passed: false, failedBlock: null },
    blocks: { total, executed: 0, failed: 0 },
    counts: { logs: 0, screenshots: 0, state: 0, perf: 0 },
  };
  if (metaExtra != null && typeof metaExtra === 'object') Object.assign(meta, metaExtra);

  const ctx = {
    env,
    skipLogs,
    runId,
    runDir,
    logsDir: path.join(runDir, 'logs'),
    screenshotsDir: path.join(runDir, 'screenshots'),
    stateDir: path.join(runDir, 'state'),
    perfDir: path.join(runDir, 'perf'),
    writeArtifact: (kind, name, content) => writeArtifact(runDir, kind, name, content),
    resolveUrl: (url) => resolveUrl(ctx, url),
    userDataPrefix: userDataPrefix || 'pw-e2e-',
  };

  try {
    meta.url = ctx.resolveUrl() || null;
  } catch (e) {
    console.warn(`[runScenario] resolveUrl() for meta failed: ${e.message}`);
  }
  writeMeta(runDir, meta);

  let passed = 0;
  let failed = 0;
  let errored = 0;
  let executed = 0;
  let exitCode = 1;

  console.log(`[runScenario] Run ID: ${runId}`);
  console.log(`[runScenario] Run dir: ${runDir}`);
  console.log(`=== E2E Runner: ${path.basename(scenarioPath)} ===`);
  console.log(`Environment: ${ctx.env}`);
  console.log(`Blocks: ${scenario.blocks.length}`);
  if (projectBlocksDir) {
    console.log(`Project blocks: ${projectBlocksDir}`);
  }
  console.log(`Shared blocks: ${sharedBlocksDir}`);
  console.log(`Screenshots dir: ${ctx.screenshotsDir}`);
  console.log('');

  try {
    for (let i = 0; i < scenario.blocks.length; i++) {
      const blockDef = scenario.blocks[i];
      const { type, ...params } = blockDef;
      // executed = 已开始执行的 block 数（含加载失败/DEP_FAIL 的这一块）
      executed++;

      // 1. 解析 block 路径（项目优先 → 共享兜底）
      const blockPath = resolveBlockPath(type, projectBlocksDir, sharedBlocksDir);
      if (!blockPath) {
        console.error(`[${i + 1}/${scenario.blocks.length}] BLOCK_NOT_FOUND: "${type}"`);
        errored++;
        ctx.failed = true;
        ctx.failedBlock = { index: i + 1, type, label: params.label || null, error: 'BLOCK_NOT_FOUND' };
        break;
      }

      // 2. 加载 block（必须在 try 内：require 抛错也要算 failed，不能漏成 passed）
      let block;
      try {
        block = require(blockPath);
        if (!block || typeof block.run !== 'function') {
          throw new Error('block module has no run() export');
        }
        if (block.deps !== undefined && !Array.isArray(block.deps)) {
          throw new Error('block.deps must be an array');
        }
      } catch (e) {
        console.error(`[${i + 1}/${scenario.blocks.length}] LOAD_FAIL: "${type}" - ${e.message}`);
        errored++;
        ctx.failed = true;
        ctx.failedBlock = { index: i + 1, type, label: params.label || null, error: `LOAD_FAIL: ${e.message}` };
        break;
      }

      // 3. 检查依赖（同样在 try 内）
      let depsMet = true;
      try {
        for (const dep of block.deps || []) {
          if (!(dep in ctx) || ctx[dep] === undefined) {
            console.error(`[${i + 1}/${scenario.blocks.length}] DEP_FAIL: "${type}" requires "${dep}" (ctx has: ${Object.keys(ctx).join(', ')})`);
            depsMet = false;
            errored++;
            ctx.failed = true;
            ctx.failedBlock = { index: i + 1, type, label: params.label || null, error: `DEP_FAIL:${dep}` };
            break;
          }
        }
      } catch (e) {
        console.error(`[${i + 1}/${scenario.blocks.length}] DEP_FAIL: "${type}" - ${e.message}`);
        depsMet = false;
        errored++;
        ctx.failed = true;
        ctx.failedBlock = { index: i + 1, type, label: params.label || null, error: `DEP_FAIL: ${e.message}` };
      }
      if (!depsMet) break;

      // 3. 执行
      try {
        console.log(`[${i + 1}/${scenario.blocks.length}] RUN: ${type}${params.player !== undefined ? ` (P${params.player + 1})` : ''}...`);
        await block.run(ctx, params);
        console.log(`[${i + 1}/${scenario.blocks.length}] PASS: ${type}`);
        passed++;
      } catch (e) {
        console.error(`[${i + 1}/${scenario.blocks.length}] FAIL: ${type} - ${e.message}`);
        const stackLines = (e.stack || '').split('\n');
        if (stackLines.length > 1) {
          console.error(`  ${stackLines.slice(0, 3).join('\n  ')}`);
        }
        failed++;
        ctx.failed = true;
        ctx.failedBlock = { index: i + 1, type, label: params.label || null, error: e.message };
        break;
      }
    }

    // ---- 结果摘要 ----
    console.log('\n=== Test Result ===');
    console.log(`Total: ${total} | Passed: ${passed} | Failed: ${failed} | Errored: ${errored}`);

    if (ctx.failed) {
      console.log('\nResult: FAILED');
    } else {
      console.log('\nResult: PASSED');
    }

    exitCode = ctx.failed ? 1 : 0;
  } catch (e) {
    console.error(`[runScenario] FATAL: ${e.message}`);
    ctx.failed = true;
    if (!ctx.failedBlock) {
      ctx.failedBlock = {
        index: executed > 0 ? executed : null,
        type: '<runner>',
        label: null,
        error: e.message,
      };
    }
    exitCode = 1;
  } finally {
    // ---- 清理 + finalize（失败/异常也必须产出完整 bundle）----
    await closeBrowsers(ctx);

    // 🔴 页面错误兜底（2026-11-21 兄弟：「e2e有报错啊！怎么没抓到报错吗」）
    // setupErrorMonitor 从 browser 块起就把 pageerror / console.error / http>=400 收进 ctx.monitors，
    // 但旧实现**从头到尾不读它** —— 只有显式写 checkErrors 块的场景才会检查（单机 74 个场景里仅 42 个写了）。
    // ⇒ 结果就是「页面明明报错了，E2E 还报绿 / 归因归到 ASSERT_FAIL」，真错误被静默吞掉。
    // 这里统一兜底：汇总未忽略的页面错误 → 写进 meta.result.pageErrors，且判失败。
    const IGNORE_PAGE_ERRORS = [
      'ERR_CONNECTION_CLOSED',
      'ERR_CONNECTION_RESET',
      'ERR_ABORTED',
      'Failed to load resource',
      'net::ERR_',
      // Chrome 103+ 已知警告（第三方库 / 浏览器自身），与业务无关，2026-11-21 实测每个场景都刷 2 条
      'Permissions policy violation',
      'unload is not allowed',
      // React 列表 key 警告（Talent/SelectLevel/SelectCareer 三处，是 React 警告不是业务错误；另案修）
      'should have a unique "key" prop',
      // 🔴 2026-11-25 补：第三方库/浏览器噪音（全局判定，不再靠每个场景各写一遍）
      //   实测依据：58 个带 checkErrors 的场景里有 30/30/27 个在 checkErrors 里各自忽略了这三项，
      //   而顶层 ignorePageErrors 没同步 → 顶层兜底照样判红。57/58 场景两处不同步，
      //   是「从未通过过的场景」名单（10 个）里的头号原因（kd-backoff-diag / ss-multi-first-diag 等全红于此）。
      'Unsupported style property', // React/antd 对 touch-action / ms-touch-action 前缀的警告（第三方库行为）
      'unknown char code',          // three MMDLoader/mmdparser 对非 Shift-JIS 名字的告警（node_modules/three/examples/jsm/libs/mmdparser.module.js）
      'favicon',                    // favicon.ico 404（浏览器自请求，与业务无关）
      // dev-server 的 HMR 事件日志（改源码后必刷，属基础设施噪音）。
      // 🔴 只忽略 Event —— `[webpack-dev-server] Errors while compiling` / `ERROR in` 是**真编译失败**，必须保留判红。
      '[webpack-dev-server] Event',
      ...(Array.isArray(scenario.ignorePageErrors) ? scenario.ignorePageErrors : []),
    ];
    const pageErrors = (ctx.monitors || [])
      .flat()
      .filter((e) => typeof e === 'string' && e.length > 0)
      .filter((e) => !IGNORE_PAGE_ERRORS.some((p) => e.includes(p)));

    if (pageErrors.length > 0) {
      console.error(`[pageErrors] 页面报错 ${pageErrors.length} 条（未声明 allowPageErrors 则判失败）：`);
      pageErrors.slice(0, 8).forEach((e) => console.error(`  ${e.slice(0, 300)}`));
      if (pageErrors.length > 8) console.error(`  ... 还有 ${pageErrors.length - 8} 条`);
      if (scenario.allowPageErrors !== true && !ctx.failed) {
        ctx.failed = true;
        ctx.failedBlock = {
          index: -1,
          type: '<pageErrors>',
          label: null,
          error: `${pageErrors.length} 条页面报错，首条：${String(pageErrors[0]).slice(0, 240)}`,
        };
        exitCode = 1; // 🔴 必须同时改返回值：passed 读 ctx.failed，但 runScenario 返回的是 exitCode
      }
    }

    // passed 必须同时满足「没有失败块」且「退出码为 0」，避免 finally 里漏掉 exitCode 写出假绿
    const passed = !ctx.failed && exitCode === 0;
    meta.exitCode = passed ? 0 : 1;
    meta.result = {
      passed,
      failedBlock: ctx.failedBlock || null,
      pageErrors: pageErrors.slice(0, 50),
    };
    meta.blocks = { total, executed, failed: ctx.failedBlock ? 1 : 0 };
    const finalMeta = finalizeRun(runDir, meta);
    console.log(`[runScenario] result: ${finalMeta.status}`);

    // 🔴 沉淀固化的自动挂点（2026-11-25 兄弟：「脚本的作用是强制提醒沉淀机制的存在，
    //    具体如何沉淀还是由 LLM 去处理」）
    // 本次 FAIL → 立刻把「去沉淀」摆到脸上（成功时静默，避免每次跑都刷噪音）。
    // 任何异常只 warn：沉淀机制绝不允许影响测试结果本身。
    try {
      if (!passed) nudgeLessons(runDir);
    } catch (e) {
      console.warn(`[e2e-lessons] 提醒跳过：${e && e.message}`);
    }
  }

  return exitCode;
}

module.exports = { runScenario };

// 沉淀固化：run 失败时把「去沉淀」强制摆到脸上（跑 prompt 拿清单）。
// 找不到 scripts/e2e-lessons.mjs（worktree 未带 / 非仓目录）就静默跳过，绝不阻断测试。
function nudgeLessons(runDir) {
  const { spawnSync } = require('child_process');
  let d = path.resolve(runDir);
  let root = null;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(d, 'scripts', 'e2e-lessons.mjs'))) { root = d; break; }
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  if (!root) return;
  const r = spawnSync(
    process.execPath,
    [path.join(root, 'scripts', 'e2e-lessons.mjs'), 'check', '--quiet'],
    { cwd: root, timeout: 15000, encoding: 'utf8' }
  );
  console.error('');
  console.error('='.repeat(78));
  console.error('[e2e-lessons] 🔴 本轮 E2E 未通过 —— 沉淀机制（G33）提醒：结论必须进唯一沉淀文件');
  console.error(`  唯一沉淀文件: 笔记/代码笔记/2026-11-09-standalone-e2e-experience-digest.md`);
  console.error('  先看清单: node scripts/e2e-lessons.mjs prompt');
  console.error('  写什么由你判断（五栏坑 / 六栏配方 / 索引行 / 指标），但 commit 前必须过:');
  console.error('  node scripts/e2e-lessons.mjs check');
  if (r && r.status !== 0 && r.stderr) {
    console.error('-'.repeat(78));
    console.error(String(r.stderr).trim());
  }
  console.error('='.repeat(78));
  console.error('');
}
