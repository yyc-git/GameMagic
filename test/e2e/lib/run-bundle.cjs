/**
 * E2E run bundle — runId 归档目录的唯一真源
 *
 * 职责：
 *   - 生成 runId / 排他创建 runDir
 *   - 原子写 meta.json / manifest.json
 *   - finalizeRun：对落盘产物重算 sha256 并写 manifest
 *   - checkRunBundle：证明产物属于同一次运行（哈希 + 时间窗 + 引用扫描）
 *   - cli：check-run-bundle.cjs 薄 wrapper 的入口
 *
 * 目录形状：
 *   __runs__/<runId>/{meta.json,manifest.json,scenario.json,logs/,screenshots/,state/,perf/}
 *
 * 退出码（checkRunBundle）：0 全过 / 1 有 FAIL / 2 用法错误或目录不存在
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCHEMA_VERSION = 1;
const SKEW_MS = 2000;
const ARTIFACT_KINDS = ['logs', 'screenshots', 'state', 'perf'];
const TEXT_EXTS = new Set(['.json', '.log', '.txt', '.md', '.html', '.csv']);

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(file) {
  return sha256Buffer(fs.readFileSync(file));
}

function utcStamp(d) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return [
    d.getUTCFullYear(),
    p(d.getUTCMonth() + 1),
    p(d.getUTCDate()),
    '-',
    p(d.getUTCHours()),
    p(d.getUTCMinutes()),
    p(d.getUTCSeconds()),
    '-',
    p(d.getUTCMilliseconds(), 3),
  ].join('');
}

function scenarioSlug(scenarioPath) {
  const base = path.basename(scenarioPath).replace(/\.json$/i, '');
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
  return slug || 'scenario';
}

function randomHex(len) {
  return crypto.randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len);
}

/**
 * 排他创建 runDir：mkdirSync 非 recursive，EEXIST 换随机后缀重试。
 * @returns {{ runId: string, runDir: string }}
 */
function createRunDir(runsRoot, scenarioPath) {
  if (!runsRoot) throw new Error('createRunDir: runsRoot required');
  fs.mkdirSync(runsRoot, { recursive: true });
  const stamp = utcStamp(new Date());
  const slug = scenarioSlug(scenarioPath);

  for (let attempt = 0; attempt < 5; attempt++) {
    const runId = `${stamp}-${slug}-${randomHex(6)}`;
    const runDir = path.join(runsRoot, runId);
    try {
      fs.mkdirSync(runDir);
      return { runId, runDir };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  throw new Error(`createRunDir: cannot allocate unique runId under ${runsRoot}`);
}

function writeJsonAtomic(file, obj) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function writeMeta(runDir, meta) {
  writeJsonAtomic(path.join(runDir, 'meta.json'), meta);
}

function readMeta(runDir) {
  return JSON.parse(fs.readFileSync(path.join(runDir, 'meta.json'), 'utf8'));
}

function logHeader(meta) {
  const scenario =
    (meta.scenario && meta.scenario.name) ||
    (meta.scenario && meta.scenario.sourcePath && path.basename(meta.scenario.sourcePath)) ||
    'manual';
  return `# runId=${meta.runId} scenario=${scenario} startedAt=${meta.startedAt}`;
}

/**
 * walk runDir，返回相对 runDir 的正斜杠路径（排除 meta.json / manifest.json）
 */
function walkRunDir(runDir) {
  const out = [];
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (!rel && (entry.name === 'meta.json' || entry.name === 'manifest.json')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, childRel);
      else out.push(childRel);
    }
  };
  walk(runDir, '');
  return out.sort();
}

function countByKind(artifacts) {
  const counts = { logs: 0, screenshots: 0, state: 0, perf: 0 };
  for (const a of artifacts) {
    const head = a.path.split('/')[0];
    if (Object.prototype.hasOwnProperty.call(counts, head)) counts[head]++;
  }
  return counts;
}

function validateRelName(name) {
  if (typeof name !== 'string' || !name) throw new Error('artifact name required');
  if (path.isAbsolute(name)) throw new Error(`artifact name must be relative: ${name}`);
  const segments = name.split(/[\\/]+/);
  if (segments.some((s) => s === '..' || s === '')) {
    throw new Error(`artifact name must not contain ".." or empty segments: ${name}`);
  }
}

/**
 * 写一个产物，父目录自动创建。拒绝绝对路径与 ".."。
 */
function writeArtifact(runDir, kind, name, content) {
  if (!runDir) throw new Error('writeArtifact: runDir required');
  if (!ARTIFACT_KINDS.includes(kind)) {
    throw new Error(`writeArtifact: unknown kind "${kind}" (expected ${ARTIFACT_KINDS.join('|')})`);
  }
  validateRelName(name);
  const file = path.join(runDir, kind, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

/**
 * 结束一次运行：walk → sha256 → manifest → 原子改写 meta。
 * @param {string} runDir
 * @param {object} meta 当前 meta（至少含 runId/startedAt/status/blocks/result/exitCode）
 * @returns {object} 最终 meta
 */
function finalizeRun(runDir, meta) {
  const endedAt = new Date().toISOString();
  const artifacts = walkRunDir(runDir).map((rel) => {
    const full = path.join(runDir, ...rel.split('/'));
    const buf = fs.readFileSync(full);
    return { path: rel, bytes: buf.length, sha256: sha256Buffer(buf) };
  });
  const counts = countByKind(artifacts);

  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    runId: meta.runId,
    generatedAt: endedAt,
    counts,
    artifacts,
  };
  writeJsonAtomic(path.join(runDir, 'manifest.json'), manifest);

  const finalMeta = {
    ...meta,
    endedAt,
    // status 必须同时由「结果」和「退出码」决定，防止两者矛盾时写出假绿
    status: meta.result && meta.result.passed && meta.exitCode === 0 ? 'passed' : 'failed',
    counts,
  };
  writeMeta(runDir, finalMeta);
  return finalMeta;
}

function comparePath(a, b) {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

/**
 * 手动脚本（非场景 runner）也能产出完整 bundle：建目录 + scenario.json + running meta。
 */
function startManualRun(runsDir, name, packageName) {
  if (!runsDir || !name || !packageName) {
    throw new Error('startManualRun: runsDir/name/packageName required');
  }
  const { runId, runDir } = createRunDir(runsDir, `${name}.json`);
  const startedAt = new Date().toISOString();
  const scenarioPath = path.join(runDir, 'scenario.json');
  fs.writeFileSync(
    scenarioPath,
    JSON.stringify({ kind: 'manual', name, runId, createdAt: startedAt }, null, 2) + '\n',
    'utf8'
  );
  const meta = {
    schemaVersion: SCHEMA_VERSION,
    runId,
    package: packageName,
    scenario: {
      origin: 'manual',
      name,
      sourcePath: scenarioPath,
      sha256: sha256File(scenarioPath),
      copy: 'scenario.json',
    },
    url: null,
    startedAt,
    endedAt: null,
    status: 'running',
    exitCode: null,
    result: { passed: false, failedBlock: null },
    blocks: { total: 0, executed: 0, failed: 0 },
    counts: { logs: 0, screenshots: 0, state: 0, perf: 0 },
  };
  writeMeta(runDir, meta);
  return { runId, runDir, meta };
}

function finishManualRun(runDir, meta, passed) {
  meta.exitCode = passed ? 0 : 1;
  meta.result = { passed: !!passed, failedBlock: null };
  return finalizeRun(runDir, meta);
}

/**
 * 校验一个 runDir 的证据自洽性。
 * @param {string} runDir
 * @returns {{ code: number, lines: string[] }}
 */
function checkRunBundle(runDir) {
  const lines = [];
  const failures = [];
  const pass = (code, detail) => lines.push(`[PASS] ${code}${detail ? ` ${detail}` : ''}`);
  const fail = (code, detail) => {
    const line = `[FAIL] ${code}${detail ? ` ${detail}` : ''}`;
    lines.push(line);
    failures.push(line);
  };
  const finish = (code) => {
    lines.push(`RESULT: ${failures.length ? `FAIL (${failures.length})` : 'PASS'}`);
    return { code, lines };
  };

  if (!runDir || !fs.existsSync(runDir) || !fs.statSync(runDir).isDirectory()) {
    fail('runDir.missing', runDir || '(no path)');
    return finish(2);
  }

  // ---- meta.schema ----
  const metaPath = path.join(runDir, 'meta.json');
  if (!fs.existsSync(metaPath)) {
    fail('meta.schema', 'meta.json missing');
    return finish(1);
  }
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch (e) {
    fail('meta.schema', `meta.json parse error: ${e.message}`);
    return finish(1);
  }
  const schemaProblems = [];
  if (meta.schemaVersion !== SCHEMA_VERSION) schemaProblems.push('schemaVersion');
  if (typeof meta.runId !== 'string' || !meta.runId) schemaProblems.push('runId');
  if (typeof meta.package !== 'string' || !meta.package) schemaProblems.push('package');
  if (!meta.scenario || typeof meta.scenario !== 'object') schemaProblems.push('scenario');
  else if (typeof meta.scenario.sha256 !== 'string' || meta.scenario.copy !== 'scenario.json') {
    schemaProblems.push('scenario.sha256/copy');
  }
  if (typeof meta.startedAt !== 'string') schemaProblems.push('startedAt');
  if (typeof meta.status !== 'string') schemaProblems.push('status');
  if (!meta.blocks || typeof meta.blocks !== 'object') schemaProblems.push('blocks');
  if (schemaProblems.length) {
    fail('meta.schema', `missing/invalid: ${schemaProblems.join(',')}`);
    return finish(1);
  }
  pass('meta.schema');

  // ---- meta.status ----
  if (meta.status === 'running') {
    fail('meta.status', 'running-incomplete');
    return finish(1);
  }
  if (meta.status !== 'passed' && meta.status !== 'failed') {
    fail('meta.status', `unknown status ${meta.status}`);
    return finish(1);
  }
  pass('meta.status', meta.status);

  // ---- meta.status-consistency（status ⇔ exitCode 交叉校验）----
  if (meta.status === 'passed' && meta.exitCode !== 0) {
    fail('meta.status-consistency', `status=passed exitCode=${meta.exitCode}`);
  } else if (meta.status === 'failed' && meta.exitCode === 0) {
    fail('meta.status-consistency', `status=failed exitCode=0`);
  } else {
    pass('meta.status-consistency', `status=${meta.status} exitCode=${meta.exitCode}`);
  }

  // ---- meta.runId ----
  const baseName = path.basename(path.resolve(runDir));
  if (meta.runId === baseName) pass('meta.runId');
  else fail('meta.runId', `dir=${baseName} meta=${meta.runId}`);

  // ---- scenario.copy ----
  const scenarioCopy = path.join(runDir, 'scenario.json');
  if (!fs.existsSync(scenarioCopy)) {
    fail('scenario.copy', 'scenario.json missing');
  } else {
    const copySha = sha256File(scenarioCopy);
    if (copySha !== meta.scenario.sha256) {
      fail('scenario.copy', `copy sha256 mismatch (meta=${meta.scenario.sha256} copy=${copySha})`);
    } else if (meta.scenario.origin === 'manual') {
      pass('scenario.copy', '(manual)');
    } else if (!meta.scenario.sourcePath || !fs.existsSync(meta.scenario.sourcePath)) {
      // 跨机/CI 只带 run 目录是合法消费场景：源文件缺失降级为 WARN
      lines.push(`[WARN] scenario.source-missing ${meta.scenario.sourcePath || '(no sourcePath)'}`);
      pass('scenario.copy');
    } else if (sha256File(meta.scenario.sourcePath) !== meta.scenario.sha256) {
      fail('scenario.copy', 'source-drift');
    } else {
      pass('scenario.copy');
    }
  }

  // ---- manifest ----
  const manifestPath = path.join(runDir, 'manifest.json');
  let manifest = null;
  if (!fs.existsSync(manifestPath)) {
    fail('manifest.integrity', 'manifest.json missing');
  } else {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (e) {
      fail('manifest.integrity', `manifest.json parse error: ${e.message}`);
    }
  }

  if (manifest && !Array.isArray(manifest.artifacts)) {
    fail('manifest.integrity', 'artifacts missing');
  }

  if (manifest && Array.isArray(manifest.artifacts)) {
    let integrityOk = true;
    for (const artifact of manifest.artifacts) {
      const full = path.join(runDir, ...String(artifact.path).split('/'));
      if (!fs.existsSync(full)) {
        fail('manifest.integrity', `${artifact.path} missing`);
        integrityOk = false;
        continue;
      }
      const buf = fs.readFileSync(full);
      if (buf.length !== artifact.bytes) {
        fail('manifest.integrity', `${artifact.path} size mismatch`);
        integrityOk = false;
      } else if (sha256Buffer(buf) !== artifact.sha256) {
        fail('manifest.integrity', `${artifact.path} sha256 mismatch`);
        integrityOk = false;
      }
    }
    if (integrityOk) pass('manifest.integrity', `artifacts=${manifest.artifacts.length}`);
  }

  if (manifest && Array.isArray(manifest.artifacts)) {
    const declared = new Set(manifest.artifacts.map((a) => String(a.path)));
    const extras = walkRunDir(runDir).filter((rel) => !declared.has(rel));
    for (const extra of extras) fail('manifest.no-undeclared', extra);
    if (!extras.length) pass('manifest.no-undeclared');
  }

  // ---- counts.<kind>：meta ↔ 磁盘 ↔ manifest 三方一致 ----
  const diskCounts = { logs: 0, screenshots: 0, state: 0, perf: 0 };
  for (const rel of walkRunDir(runDir)) {
    const head = rel.split('/')[0];
    if (Object.prototype.hasOwnProperty.call(diskCounts, head)) diskCounts[head]++;
  }
  for (const kind of ['logs', 'screenshots', 'state', 'perf']) {
    const declared = meta.counts && typeof meta.counts[kind] === 'number' ? meta.counts[kind] : null;
    const declaredManifest = manifest && manifest.counts && typeof manifest.counts[kind] === 'number'
      ? manifest.counts[kind]
      : null;
    const actual = diskCounts[kind];
    if (declared === actual && declaredManifest === actual) {
      pass(`counts.${kind}`, `declared=${declared} actual=${actual}`);
    } else {
      fail(`counts.${kind}`, `declared=${declared} actual=${actual}`);
    }
  }

  // ---- time.window ----
  if (manifest && Array.isArray(manifest.artifacts)) {
    const startedMs = Date.parse(meta.startedAt);
    const endedMs = Date.parse(meta.endedAt);
    if (Number.isNaN(startedMs) || Number.isNaN(endedMs)) {
      fail('time.window', 'invalid startedAt/endedAt');
    } else {
      const lower = startedMs - SKEW_MS;
      const upper = endedMs + SKEW_MS;
      let windowOk = true;
      for (const artifact of manifest.artifacts) {
        const full = path.join(runDir, ...String(artifact.path).split('/'));
        if (!fs.existsSync(full)) continue;
        const mtime = fs.statSync(full).mtimeMs;
        if (mtime < lower || mtime > upper) {
          fail('time.window', `${artifact.path} mtime outside window`);
          windowOk = false;
        }
      }
      if (windowOk) pass('time.window', `artifacts=${manifest.artifacts.length} skew=${SKEW_MS}ms`);
    }
  }

  // ---- logs.runId-header（递归 logs/**/*.log）----
  const logFiles = walkRunDir(runDir).filter(
    (rel) => rel.startsWith('logs/') && rel.toLowerCase().endsWith('.log')
  );
  let headerOk = true;
  for (const rel of logFiles) {
    const full = path.join(runDir, ...rel.split('/'));
    const firstLine = fs.readFileSync(full, 'utf8').split('\n')[0] || '';
    if (!firstLine.includes(`runId=${meta.runId}`)) {
      fail('logs.runId-header', rel);
      headerOk = false;
    }
  }
  if (headerOk) pass('logs.runId-header');

  // ---- no.foreign-refs ----
  let scanned = 0;
  let foreignOk = true;
  const checkForeign = (rel) => {
    const ext = path.extname(rel).toLowerCase();
    if (!TEXT_EXTS.has(ext)) return;
    const full = path.join(runDir, ...rel.split('/'));
    let text;
    try {
      text = fs.readFileSync(full, 'utf8');
    } catch {
      return;
    }
    scanned++;
    if (text.includes('__logs__')) {
      fail('no.foreign-refs', `${rel} contains "__logs__"`);
      foreignOk = false;
    }
    const otherRuns = new Set();
    const runsRe = /__runs__[\\/]+([^\\/\s"'<>]+)/g;
    let m;
    while ((m = runsRe.exec(text)) !== null) {
      if (m[1] !== meta.runId) otherRuns.add(m[1]);
    }
    for (const other of otherRuns) {
      fail('no.foreign-refs', `${rel} references run ${other}`);
      foreignOk = false;
    }
    // 绝对 screenshots 路径只对 .json 产物判定：.log 里出现普通 "screenshots" 词是合法日志
    if (ext === '.json') {
      const absShotsRe = /(?:[A-Za-z]:[\\/]|\\\\)[^\s"'<>]*?[\\/]screenshots[\\/]/g;
      while ((m = absShotsRe.exec(text)) !== null) {
        const raw = m[0].replace(/[\\/]screenshots[\\/]$/i, '');
        if (!comparePath(raw, runDir)) {
          fail('no.foreign-refs', `${rel} references external screenshots path`);
          foreignOk = false;
          break;
        }
      }
    }
  };
  const allRel = manifest && Array.isArray(manifest.artifacts)
    ? manifest.artifacts.map((a) => String(a.path))
    : walkRunDir(runDir);
  for (const rel of allRel) checkForeign(rel);
  if (foreignOk) pass('no.foreign-refs', `scanned=${scanned}`);

  return finish(failures.length ? 1 : 0);
}

/**
 * CLI 入口：wrapper 只做 process.exit(cli(process.argv))。
 */
function cli(argv) {
  const runDir = argv[2];
  if (!runDir) {
    console.error('Usage: node check-run-bundle.cjs <runDir>');
    console.log('[FAIL] runDir.missing (no path)');
    console.log('RESULT: FAIL (1)');
    return 2;
  }
  const { code, lines } = checkRunBundle(path.resolve(runDir));
  for (const line of lines) console.log(line);
  return code;
}

module.exports = {
  SCHEMA_VERSION,
  sha256Buffer,
  sha256File,
  createRunDir,
  writeJsonAtomic,
  writeMeta,
  readMeta,
  logHeader,
  walkRunDir,
  writeArtifact,
  finalizeRun,
  startManualRun,
  finishManualRun,
  checkRunBundle,
  cli,
};
