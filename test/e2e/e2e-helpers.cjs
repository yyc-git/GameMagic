/**
 * E2E Helpers — GameMagic 版
 *
 * 结构与 GTS-Play 的 test/e2e/e2e-helpers.cjs 保持一致（同一套积木式框架），
 * 但去掉了 GTS 业务耦合，只保留通用工具。
 */

const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const START_TIME = Date.now();
const BASE_URL = process.env.GM_E2E_BASE_URL || `http://127.0.0.1:${process.env.GM_E2E_PORT || 43100}`;

function spacedRegexPattern(text) {
  const clean = String(text).replace(/\s+/g, '');
  return clean
    .split('')
    .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s*');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function log(m) {
  console.log(`[${((Date.now() - START_TIME) / 1000).toFixed(1)}s] ${m}`);
}

function elapsed() {
  return ((Date.now() - START_TIME) / 1000).toFixed(1);
}

function getPageUrl() {
  return BASE_URL + '/';
}

function resolveUrl(_ctx, url) {
  return url || getPageUrl();
}

const CHROME_ARGS = [
  '--window-size=1400,900',
  '--disable-infobars',
  '--disable-permission-requests',
  '--deny-permission-prompts',
  '--no-default-browser-check',
  '--no-first-run',
  '--disable-default-apps',
  '--disable-sync',
  '--disable-background-networking',
  '--enable-webgl'
];

function setupErrorMonitor(page, pageName) {
  const errors = [];
  const consoleHandler = (msg) => {
    if (msg.type() === 'error') {
      const text = `[${pageName}] [ERROR] ${msg.text()}`;
      errors.push(text);
      console.log(text);
    }
  };
  const pageErrorHandler = (err) => {
    const text = `[${pageName}] [PAGE_ERROR] ${err.message}`;
    errors.push(text);
    console.log(text);
  };
  page.on('console', consoleHandler);
  page.on('pageerror', pageErrorHandler);
  return {
    errors,
    stop: () => {
      page.removeListener('console', consoleHandler);
      page.removeListener('pageerror', pageErrorHandler);
      return [...errors];
    }
  };
}

function killPlaywrightChrome() {
  if (process.platform !== 'win32') {
    return;
  }
  try {
    execSync(
      'powershell -NoProfile -Command "Get-Process -Name chrome -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match \'playwright\' -or $_.CommandLine -match \'remote-debugging\' } | Stop-Process -Force"',
      { timeout: 5000, stdio: 'ignore' }
    );
  } catch {
    // best effort
  }
}

function saveE2EData(consoleLogs, label, options = {}) {
  const runDir = options.runDir;
  if (!runDir) throw new Error('saveE2EData: options.runDir is required');
  const meta = JSON.parse(fs.readFileSync(path.join(runDir, 'meta.json'), 'utf8'));
  const logsDir = path.join(runDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  let base = label;
  let n = 2;
  while (fs.existsSync(path.join(logsDir, `${base}.log`))) {
    base = `${label}-${n++}`;
  }
  const header = `# runId=${meta.runId} scenario=${path.basename(
    (meta.scenario && meta.scenario.sourcePath) || 'manual'
  )} startedAt=${meta.startedAt}`;
  const body = consoleLogs && consoleLogs.length ? consoleLogs.join('\n') : '(no console logs captured)';
  fs.writeFileSync(path.join(logsDir, `${base}.log`), `${header}\n${body}`, 'utf8');
  log(`日志已保存: ${path.join(logsDir, `${base}.log`)}`);
}

module.exports = {
  spacedRegexPattern,
  sleep,
  log,
  elapsed,
  START_TIME,
  BASE_URL,
  CHROME_ARGS,
  getPageUrl,
  resolveUrl,
  setupErrorMonitor,
  killPlaywrightChrome,
  saveE2EData,
  tempUserDataDir: () =>
    path.join(os.tmpdir(), 'pw-gm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8))
};
