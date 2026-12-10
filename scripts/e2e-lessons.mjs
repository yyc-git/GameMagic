#!/usr/bin/env node
/**
 * E2E 沉淀门禁（GameMagic 版 · 自动生成 by e2e-cross-project-parity-check / G106）
 *
 * 口径与 GTS-Play 同一套：唯一沉淀文件，动了 E2E 必须同步沉淀；不代写内容，只强制它存在。
 *   node scripts/e2e-lessons.mjs check [--quiet]   # 0 通过 / 1 该沉淀没沉淀
 *   node scripts/e2e-lessons.mjs prompt             # 打印本次该写什么
 *   node scripts/e2e-lessons.mjs --self-test
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

/** 纯函数：找唯一 digest（名字含 e2e 与 digest 的 .md；必须恰好一个，防双写） */
export function findDigest(root, files) {
  const hit = files.filter((f) => /e2e/i.test(f) && /digest/i.test(f) && f.endsWith('.md'));
  return hit.length === 1 ? hit[0] : '';
}

/** 纯函数：判断「动了 E2E 但没动 digest」 */
export function judge(stagedFiles, digestRel, digestText) {
  const problems = [];
  if (!digestRel) return { ok: false, problems: ['找不到唯一 e2e digest（名字含 e2e 与 digest 的 .md）'] };
  if (!digestText) problems.push('digest 文件读不到');
  else if (!/下次怎么提前发现/.test(digestText)) problems.push('digest 缺「下次怎么提前发现」段（五栏骨架被删）');
  const e2eTouched = stagedFiles.filter((f) => /(test\/e2e|scripts\/e2e-)/.test(f) && !/(__runs__|reports\/|results\/)/.test(f));
  const digestTouched = stagedFiles.includes(digestRel);
  if (e2eTouched.length && !digestTouched) problems.push('动了 E2E（' + e2eTouched.slice(0, 5).join(', ') + '）但没同步 digest');
  return { ok: problems.length === 0, problems };
}

function listDigestCandidates() {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 4) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!/node_modules|\.git|dist/.test(e.name)) walk(p, depth + 1); continue; }
      if (e.isFile() && e.name.endsWith('.md')) out.push(path.relative(REPO_ROOT, p).replace(/\\/g, '/'));
    }
  };
  walk(path.join(REPO_ROOT, '笔记'), 0);
  return out;
}

function staged() {
  try {
    return execSync('git diff --cached --name-only', { cwd: REPO_ROOT, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
  } catch { return []; }
}

const argv = process.argv.slice(2);
if (argv.includes('--self-test')) {
  let bad = 0;
  const t = (n, ok) => { if (!ok) bad++; console.log('  ' + (ok ? '✅' : '❌') + ' ' + n); };
  const files = ['笔记/a-e2e-digest.md', '笔记/b.md'];
  t('findDigest：唯一命中', findDigest(REPO_ROOT, files) === '笔记/a-e2e-digest.md');
  t('findDigest：两个候选 → 空（禁双写）', findDigest(REPO_ROOT, ['笔记/a-e2e-digest.md', '笔记/c-E2E-DIGEST.md']) === '');
  t('judge：动了 E2E 没动 digest → 红', judge(['packages/x/test/e2e/a.json'], '笔记/d.md', '下次怎么提前发现').ok === false);
  t('judge：动了 E2E 且动 digest → 绿', judge(['packages/x/test/e2e/a.json', '笔记/d.md'], '笔记/d.md', '下次怎么提前发现').ok === true);
  t('judge：没动 E2E → 绿（不误报）', judge(['src/a.ts'], '笔记/d.md', '下次怎么提前发现').ok === true);
  t('judge：digest 缺五栏骨架 → 红', judge([], '笔记/d.md', '只有标题').ok === false);
  console.log(bad === 0 ? 'SELF-TEST OK' : 'SELF-TEST FAILED (' + bad + ')');
  process.exit(bad === 0 ? 0 : 1);
}

const digestRel = findDigest(REPO_ROOT, listDigestCandidates());
const digestText = digestRel ? (() => { try { return fs.readFileSync(path.join(REPO_ROOT, digestRel), 'utf8'); } catch { return ''; } })() : '';
if (argv.includes('prompt')) {
  console.log('本次该沉淀什么（唯一真相文件：' + (digestRel || '(缺)') + '）：');
  console.log(' 1) 现象（可复现事实，贴 runId/日志）');
  console.log(' 2) 根因（哪一层，禁猜）');
  console.log(' 3) 怎么修（改了什么，file:line）');
  console.log(' 4) 怎么验证（贴 exit code / 真实输出）');
  console.log(' 5) 下次怎么提前发现（可跑命令）');
  process.exit(0);
}
const res = judge(staged(), digestRel, digestText);
if (!res.ok) {
  if (!argv.includes('--quiet')) {
    console.error('❌ G33 沉淀门禁：' + res.problems.join('；'));
    console.error('   → node scripts/e2e-lessons.mjs prompt 看清单；写进 ' + (digestRel || '唯一 digest'));
  }
  process.exit(1);
}
if (!argv.includes('--quiet')) console.log('✅ e2e-lessons check 通过 | ' + digestRel);
process.exit(0);
