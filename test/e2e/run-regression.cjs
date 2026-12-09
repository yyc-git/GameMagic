/**
 * E2E Regression Runner（GameMagic 版）
 *
 * 与 GTS-Play 的 run-regression.cjs 同一套框架：
 *   - 遍历 scenarios/ 下的 JSON 场景
 *   - 每个场景交给 e2e-runner.cjs 执行
 *   - 退出码 0（全部通过） / 1（有失败）
 *
 * 额外职责：GameMagic 是本地 daemon 应用，runner 负责拉起/关闭 daemon。
 *
 * 用法：
 *   node test/e2e/run-regression.cjs [--env local] [--scenarios gm-smoke]
 *                                     [--skip-logs] [--port 43100]
 */

const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const { execSync, spawn, spawnSync } = require('child_process');

const args = process.argv.slice(2);
function getArgValue(name) {
  const idx = args.indexOf(name);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

const env = getArgValue('--env') || 'local';
const skipLogs = args.indexOf('--skip-logs') !== -1;
const scenariosRaw = getArgValue('--scenarios');
const port = Number(getArgValue('--port') || process.env.GM_E2E_PORT || 43100);

const repoRoot = path.resolve(__dirname, '..', '..');
const scenariosDir = path.join(__dirname, 'scenarios');
const runnerPath = path.join(__dirname, 'e2e-runner.cjs');
const projectsDir = path.join(__dirname, '.tmp-projects');

function selectScenarios(raw) {
  let files;
  try {
    files = fs.readdirSync(scenariosDir).filter((f) => f.endsWith('.json')).sort();
  } catch (e) {
    console.error(`[regression] ❌ 无法读取 scenarios 目录: ${scenariosDir}`);
    process.exit(1);
  }
  if (!raw) return files;
  const wanted = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const selected = files.filter((f) => wanted.includes(path.basename(f, '.json')));
  if (selected.length === 0) {
    console.error(`[regression] ❌ --scenarios "${raw}" 没有匹配到场景（可选：${files.join(', ')}）`);
    process.exit(1);
  }
  return selected;
}

function isPortOpen(targetPort) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: targetPort });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(1000, () => done(false));
  });
}

function requestHealth(targetPort) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port: targetPort, path: '/api/health', timeout: 1500 },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForHealth(targetPort, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await requestHealth(targetPort)) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGTERM');
    }
  } catch {
    // best effort
  }
}

/** 记录运行前 43200-43209 上已存在的游戏服务 PID，用于只清理本次新拉起的服务。 */
function gameServerPids() {
  const pids = new Set();
  if (process.platform !== 'win32') return pids;
  try {
    const out = execSync('netstat -ano', { encoding: 'utf8', timeout: 10000 });
    for (const line of out.split(/\r?\n/)) {
      const m = /:(\d{5})\s+\S+\s+LISTENING\s+(\d+)/.exec(line);
      if (!m) continue;
      const portNum = Number(m[1]);
      if (portNum >= 43200 && portNum < 43210) {
        pids.add(Number(m[2]));
      }
    }
  } catch {
    // best effort
  }
  return pids;
}

function cleanupNewGameServers(before) {
  for (const pid of gameServerPids()) {
    if (!before.has(pid)) {
      killTree(pid);
    }
  }
}

async function startDaemon() {
  if (await isPortOpen(port)) {
    if (!(await waitForHealth(port, 120000))) {
      throw new Error(`端口 ${port} 已被占用，但 /api/health 在 120s 内未就绪`);
    }
    console.log(`[regression] 复用已在 ${port} 运行的 daemon`);
    return null;
  }

  fs.mkdirSync(projectsDir, { recursive: true });
  const child = spawn(process.execPath, ['--import', 'tsx', 'packages/gm-daemon/src/index.ts'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      GM_PORT: String(port),
      GM_PROJECTS_DIR: projectsDir,
      GM_REPO_ROOT: repoRoot,
      GM_ARCH: 'v02'
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });

  child.stdout.on('data', (d) => process.stdout.write(`[daemon] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[daemon] ${d}`));

  const ok = await waitForHealth(port, 120000);
  if (!ok) {
    killTree(child.pid);
    throw new Error(`daemon 未在 120s 内就绪 (http://127.0.0.1:${port}/api/health)`);
  }
  console.log(`[regression] daemon 已就绪 http://127.0.0.1:${port}`);
  return child;
}

function runScenario(file) {
  const scenarioPath = path.join(scenariosDir, file);
  const runnerArgs = [runnerPath, scenarioPath, '--env', env];
  if (skipLogs) runnerArgs.push('--skip-logs');
  console.log(`[regression] ▶ ${file}`);
  const result = spawnSync(process.execPath, runnerArgs, {
    cwd: __dirname,
    stdio: 'inherit',
    env: { ...process.env, GM_E2E_PORT: String(port) }
  });
  return result.status;
}

(async () => {
  const files = selectScenarios(scenariosRaw);
  process.env.GM_E2E_PORT = String(port);

  console.log(
    `[regression] 共 ${files.length} 个场景，环境: ${env}，端口: ${port}${skipLogs ? '，--skip-logs' : ''}`
  );
  console.log('');

  let daemon = null;
  let failed = [];
  const gameServersBefore = gameServerPids();
  try {
    daemon = await startDaemon();
    for (const file of files) {
      const code = runScenario(file);
      if (code === 0) {
        console.log(`[regression] ✅ ${file} 通过\n`);
      } else {
        failed.push({ file, code });
        console.log(`[regression] ❌ ${file} 失败 (exit code ${code})\n`);
      }
    }
  } catch (e) {
    console.error(`[regression] ❌ 运行时错误: ${e.message}`);
    failed.push({ file: '<daemon>', code: 1 });
  } finally {
    if (daemon) {
      killTree(daemon.pid);
    }
    cleanupNewGameServers(gameServersBefore);
  }

  console.log('='.repeat(50));
  console.log(`[regression] 结果: ${files.length - failed.length} 通过, ${failed.length} 失败 / 共 ${files.length}`);
  if (failed.length > 0) {
    for (const f of failed) {
      console.log(`  ${f.file} — exit ${f.code}`);
    }
    process.exit(1);
  }
  console.log('[regression] ✅ 全部通过');
  process.exit(0);
})().catch((e) => {
  console.error('[regression] ❌ 运行时错误:', e.message);
  process.exit(1);
});
