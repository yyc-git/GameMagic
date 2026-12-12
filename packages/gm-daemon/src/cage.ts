import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import type { WorkApplyResult } from "gm-protocol";
import type {
  CageCheck,
  CageCheckId,
  CageSpec,
  Patch,
  PatchFile
} from "gm-protocol-edit";
import { PATCH_EXAMPLE, validatePatch } from "gm-protocol-edit";
import { repoRoot, workRoot } from "./config";
import { emitEvent } from "./core";
import { assertSpawnEnv, sanitizeChildEnv } from "./env";
import { fail } from "./errors";
import { assertWithin, projectDir } from "./paths";
import { workApply } from "./work";

export type { CageCheck, CageSpec } from "gm-protocol-edit";

const CHECK_NAMES: Record<CageCheckId, string> = {
  1: "结构",
  2: "范围",
  3: "机制",
  4: "依赖",
  5: "类型",
  6: "运行",
  7: "测试"
};

function normalize(rel: string): string {
  return String(rel || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+$/, "");
}

function globToRegExp(pattern: string): RegExp {
  const normalized = normalize(pattern);
  let out = "";
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        out += ".*";
        i += 1;
      } else {
        out += "[^/]*";
      }
    } else if (".+^${}()|[]\\".includes(ch)) {
      out += "\\" + ch;
    } else {
      out += ch;
    }
  }
  return new RegExp(`^${out}$`);
}

function matchesAny(rel: string, patterns: string[]): boolean {
  return patterns.some((pattern) => globToRegExp(pattern).test(rel));
}

function isMechanismPath(rel: string, spec: CageSpec): boolean {
  if (matchesAny(rel, spec.mechanismPaths)) {
    return true;
  }
  return (
    /(^|\/)module\.json$/.test(rel) ||
    /(^|\/)kernel(\/|$)/.test(rel) ||
    /(^|\/)gm-protocol(\/|$)/.test(rel) ||
    /(^|\/)gm-kernel(\/|$)/.test(rel)
  );
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function dependenciesOf(value: Record<string, unknown> | null): Record<string, string> {
  const deps = value?.dependencies;
  if (!deps || typeof deps !== "object" || Array.isArray(deps)) {
    return {};
  }
  return deps as Record<string, string>;
}

function checkStructure(patch: Patch): CageCheck {
  const result = validatePatch(patch);
  return {
    id: 1,
    name: CHECK_NAMES[1],
    ok: result.ok,
    detail: result.ok
      ? `PatchSchema 合法，${patch.files.length} 个文件`
      : `${result.errors.join("；")}。正确示例:\n${PATCH_EXAMPLE}`
  };
}

function checkScope(spec: CageSpec, patch: Patch): CageCheck {
  const scope = new Set(spec.scope.map(normalize));
  const touched = patch.files.map((file) => normalize(file.path));
  const outside = touched.filter((file) => !scope.has(file));
  const mustTouch = (spec.mustTouch ?? []).map(normalize);
  const missing = mustTouch.filter((file) => !touched.includes(file));
  const problems: string[] = [];
  if (outside.length) {
    problems.push(`改到 scope 外: ${outside.join(", ")}`);
  }
  if (missing.length) {
    problems.push(`未命中声明目标: ${missing.join(", ")}`);
  }
  if (!touched.length) {
    problems.push("patch 未改动任何文件");
  }
  return {
    id: 2,
    name: CHECK_NAMES[2],
    ok: problems.length === 0,
    detail: problems.length
      ? problems.join("；")
      : `${touched.length} 个文件全部在 scope 内`
  };
}

function checkMechanism(spec: CageSpec, patch: Patch): CageCheck {
  const hits = patch.files
    .map((file) => normalize(file.path))
    .filter((file) => isMechanismPath(file, spec));
  return {
    id: 3,
    name: CHECK_NAMES[3],
    ok: hits.length === 0,
    detail: hits.length ? `触及机制文件: ${hits.join(", ")}` : "未触及 kernel / gm-protocol / manifest"
  };
}

function checkDependencies(spec: CageSpec, patch: Patch, root: string): CageCheck {
  const manifests = patch.files.filter((file) => /(^|\/)package\.json$/.test(normalize(file.path)));
  if (!manifests.length) {
    return { id: 4, name: CHECK_NAMES[4], ok: true, detail: "未触及 package.json" };
  }
  const problems: string[] = [];
  for (const file of manifests) {
    const rel = normalize(file.path);
    if (file.delete === true) {
      problems.push(`${rel} 不能删除`);
      continue;
    }
    const oldValue = readJson(path.resolve(root, rel));
    let newValue: Record<string, unknown> | null = null;
    try {
      newValue = JSON.parse(String(file.content)) as Record<string, unknown>;
    } catch {
      problems.push(`${rel} 不是合法 JSON`);
      continue;
    }
    const before = dependenciesOf(oldValue);
    const after = dependenciesOf(newValue);
    const added = Object.keys(after).filter((key) => !(key in before));
    if (added.length) {
      problems.push(`${rel} 新增依赖: ${added.join(", ")}`);
    }
    if (spec.dependenciesLocked) {
      const removed = Object.keys(before).filter((key) => !(key in after));
      const changed = Object.keys(before).filter(
        (key) => key in after && before[key] !== after[key]
      );
      if (removed.length) {
        problems.push(`${rel} 删除依赖: ${removed.join(", ")}`);
      }
      if (changed.length) {
        problems.push(`${rel} 修改依赖版本: ${changed.join(", ")}`);
      }
    }
  }
  return {
    id: 4,
    name: CHECK_NAMES[4],
    ok: problems.length === 0,
    detail: problems.length ? problems.join("；") : "依赖未新增（locked 时也未变动）"
  };
}

function shouldCopy(rel: string): boolean {
  const posix = rel.replace(/\\/g, "/");
  if (posix === "node_modules" || posix.startsWith("node_modules/")) {
    return false;
  }
  const blocked = [
    ".gamemagic/events",
    ".gamemagic/checkpoints",
    ".gamemagic/checkpoints-archive",
    ".gamemagic/work",
    ".gamemagic/runtime"
  ];
  return !blocked.some((prefix) => posix === prefix || posix.startsWith(prefix + "/"));
}

function copyTree(src: string, dst: string, rel = ""): void {
  if (!fs.existsSync(src)) {
    return;
  }
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (!shouldCopy(childRel)) {
      continue;
    }
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyTree(from, to, childRel);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}

function linkNodeModules(projectRoot: string, overlay: string): void {
  const target = path.join(overlay, "node_modules");
  if (fs.existsSync(target)) {
    return;
  }
  const candidates = [
    path.join(projectRoot, "node_modules"),
    path.join(repoRoot(), "node_modules")
  ];
  const source = candidates.find((candidate) => fs.existsSync(candidate));
  if (!source) {
    return;
  }
  try {
    fs.symlinkSync(source, target, process.platform === "win32" ? "junction" : "dir");
  } catch {
    // If symlinks are unavailable the check will fail loudly instead of
    // silently pretending to run (no node_modules => jest cannot resolve).
  }
}

function buildOverlay(projectRoot: string, patch: Patch): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-cage-"));
  copyTree(projectRoot, dir);
  // Check #7 runs the project's tests. The real project's node_modules is
  // skipped during copy, so link it in; otherwise any real project fails with
  // "jest not found" (audit #8).
  linkNodeModules(projectRoot, dir);
  for (const file of patch.files) {
    const target = assertWithin(dir, normalize(file.path));
    if (file.delete === true) {
      fs.rmSync(target, { force: true });
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, String(file.content ?? ""), "utf8");
  }
  return dir;
}

function hasTypeScriptChange(patch: Patch): boolean {
  return patch.files.some((file) => /\.(ts|tsx|mts|cts)$/i.test(file.path));
}

function checkTypes(patch: Patch, overlay: string): CageCheck {
  if (!hasTypeScriptChange(patch)) {
    return { id: 5, name: CHECK_NAMES[5], ok: true, detail: "无 .ts/.tsx 变更，跳过 tsc" };
  }
  let tsc: string;
  try {
    tsc = require.resolve("typescript/bin/tsc");
  } catch {
    return { id: 5, name: CHECK_NAMES[5], ok: false, detail: "找不到 typescript，无法执行 tsc" };
  }
  const projectTsconfig = path.join(overlay, "tsconfig.json");
  let config = projectTsconfig;
  if (!fs.existsSync(projectTsconfig)) {
    config = path.join(overlay, "tsconfig.cage.json");
    fs.writeFileSync(
      config,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "CommonJS",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            types: []
          },
          include: ["**/*.ts", "**/*.tsx"]
        },
        null,
        2
      ),
      "utf8"
    );
  }
  const result = spawnSync(process.execPath, [tsc, "--noEmit", "-p", config], {
    cwd: overlay,
    // tsc runs over agent-authored TypeScript: never inherit cloud creds.
    env: assertSpawnEnv(sanitizeChildEnv()),
    encoding: "utf8",
    timeout: 120000,
    windowsHide: true
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`.trim();
  if (result.status === 0) {
    return { id: 5, name: CHECK_NAMES[5], ok: true, detail: "tsc --noEmit 通过" };
  }
  const head = output.split(/\r?\n/).slice(0, 5).join("\n");
  return { id: 5, name: CHECK_NAMES[5], ok: false, detail: `tsc 退出码 ${result.status}\n${head}` };
}

function contentType(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".html") return "text/html; charset=utf-8";
  if (ext === ".js" || ext === ".mjs") return "text/javascript; charset=utf-8";
  if (ext === ".css") return "text/css; charset=utf-8";
  return "application/octet-stream";
}

function serveDirectory(root: string): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const pathname = decodeURIComponent((req.url || "/").split("?")[0] || "/");
      const target = path.resolve(root, pathname === "/" ? "index.html" : pathname.replace(/^\/+/, ""));
      const rel = path.relative(path.resolve(root), target);
      if (rel.startsWith("..") || path.isAbsolute(rel) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": contentType(target) });
      fs.createReadStream(target).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}/`,
        close: () => new Promise<void>((done) => server.close(() => done()))
      });
    });
  });
}

function selectorPresent(html: string, selector: string): boolean {
  if (!selector) {
    return true;
  }
  if (selector.startsWith("#")) {
    return new RegExp(`id\\s*=\\s*["']?${selector.slice(1)}["'\\s>]`).test(html);
  }
  if (selector.startsWith(".")) {
    return new RegExp(`class\\s*=\\s*["'][^"']*\\b${selector.slice(1)}\\b`).test(html);
  }
  return html.includes(selector);
}

interface PlaywrightLike {
  chromium: {
    launch(options: Record<string, unknown>): Promise<{
      newPage(): Promise<{
        on(event: string, cb: (payload: { type?: () => string; text?: () => string; message?: string } | Error) => void): void;
        goto(url: string, options: Record<string, unknown>): Promise<unknown>;
        locator(selector: string): { count(): Promise<number> };
      }>;
      close(): Promise<void>;
    }>;
  };
}

function loadPlaywright(): PlaywrightLike | null {
  try {
    // Optional dependency: the daemon still works with the static fallback.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require("@playwright/test") as PlaywrightLike;
  } catch {
    return null;
  }
}

async function checkRuntime(spec: CageSpec, patch: Patch, overlay: string): Promise<CageCheck> {
  const runtime = spec.runtime ?? {};
  const entry = normalize(runtime.path ?? "index.html");
  const selector = runtime.selector ?? "body";
  const target = path.join(overlay, entry);
  if (!fs.existsSync(target)) {
    return { id: 6, name: CHECK_NAMES[6], ok: false, detail: `目标页面不存在: ${entry}` };
  }
  const server = await serveDirectory(overlay);
  const pageUrl = new URL(entry, server.url).toString();
  try {
    const html = fs.readFileSync(target, "utf8");
    if (!selectorPresent(html, selector)) {
      return { id: 6, name: CHECK_NAMES[6], ok: false, detail: `目标元素不存在: ${selector}` };
    }
    const playwright = loadPlaywright();
    if (!playwright) {
      return {
        id: 6,
        name: CHECK_NAMES[6],
        ok: true,
        detail: `静态自检通过（${entry} 状态 200，命中 ${selector}）；未安装 Playwright，跳过 console 监听`
      };
    }
    const browser = await playwright.chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("console", (message) => {
        const typed = message as { type?: () => string; text?: () => string };
        if (typeof typed.type === "function" && typed.type() === "error") {
          errors.push(typeof typed.text === "function" ? typed.text() : "console.error");
        }
      });
      page.on("pageerror", (error) => {
        errors.push(error instanceof Error ? error.message : String(error));
      });
      const response = await page.goto(pageUrl, { waitUntil: "load", timeout: 15000 });
      const matched = await page.locator(selector).count();
      const status = response && typeof (response as { status(): number }).status === "function"
        ? (response as { status(): number }).status()
        : 200;
      if (errors.length) {
        return { id: 6, name: CHECK_NAMES[6], ok: false, detail: `页面报错: ${errors.slice(0, 5).join(" | ")}` };
      }
      if (!matched) {
        return { id: 6, name: CHECK_NAMES[6], ok: false, detail: `目标元素不存在: ${selector}` };
      }
      return {
        id: 6,
        name: CHECK_NAMES[6],
        ok: true,
        detail: `页面加载 ${pageUrl} 状态 ${status}，无 console.error / uncaught，命中 ${selector}`
      };
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}

function listFeatureFiles(root: string): string[] {
  const base = path.join(root, ".gamemagic", "specs");
  const out: string[] = [];
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) {
      return;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith(".feature")) {
        out.push(full);
      }
    }
  };
  walk(path.join(base, "inherited"));
  walk(path.join(base, "changes"));
  return out;
}

function countScenarios(files: string[]): number {
  let total = 0;
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    total += (text.match(/^\s*Scenario(?: Outline)?:/gm) ?? []).length;
  }
  return total;
}

/**
 * N6: a `.feature` file existing is not proof that jest executed it. The daemon
 * only runs the project's test suite, so a feature counts as executed only when
 * some test source actually loads it (e.g. `loadFeature('.../x.feature')`).
 * Without that evidence gate #7 must be reported as skipped, never as "passed".
 */
function featureLoadedByTests(overlay: string, feature: string): boolean {
  const base = path.basename(feature);
  const stack = [overlay];
  while (stack.length) {
    const dir = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!/\.(?:c|m)?(?:t|j)sx?$/.test(entry.name)) {
        continue;
      }
      let text = "";
      try {
        text = fs.readFileSync(full, "utf8");
      } catch {
        continue;
      }
      if (/\bloadFeature\b/.test(text) && text.includes(base)) {
        return true;
      }
    }
  }
  return false;
}

function isJestProject(overlay: string, testScript: string): boolean {
  if (/\bjest\b/.test(testScript)) {
    return true;
  }
  if (/^vitest\b|^node\b|^mocha\b|^ava\b|^tap\b/.test(testScript.trim())) {
    return false;
  }
  return ["jest.config.js", "jest.config.cjs", "jest.config.mjs", "jest.config.ts"].some((name) =>
    fs.existsSync(path.join(overlay, name))
  );
}

function checkTests(overlay: string): CageCheck {
  const features = listFeatureFiles(overlay);
  if (!features.length) {
    return { id: 7, name: CHECK_NAMES[7], ok: true, detail: "inherited/ + changes/ 无场景" };
  }
  const scenarios = countScenarios(features);
  const pkg = readJson(path.join(overlay, "package.json"));
  const scripts = (pkg?.scripts as Record<string, string> | undefined) ?? {};
  const testScript = typeof scripts.test === "string" ? scripts.test : "";

  // N6: a scenario file does not imply a runnable test. If the project has no
  // test script at all, this is a genuine "no tests" case: skip (do NOT block,
  // and do NOT claim the check ran). This must not be used to mask failures.
  if (!testScript) {
    return {
      id: 7,
      name: CHECK_NAMES[7],
      ok: true,
      skipped: true,
      detail: `${scenarios} 个场景存在，但项目没有 test 脚本；回归检查 skipped（未执行）`
    };
  }

  // The daemon only knows how to run jest. Running an arbitrary project
  // `scripts.test` through a shell would reintroduce the audit #7 RCE, so any
  // other runner is explicitly skipped rather than falsely rejected.
  if (!isJestProject(overlay, testScript)) {
    return {
      id: 7,
      name: CHECK_NAMES[7],
      ok: true,
      skipped: true,
      detail: `skipped：仅支持 jest 回归，项目 test 脚本不是 jest（未执行 ${testScript.trim().slice(0, 60)}）`
    };
  }

  let jestCli = "";
  try {
    // `jest/bin/jest.js` is blocked by the package "exports" map on modern
    // Node; resolving package.json is stable.
    const jestPkg = require.resolve("jest/package.json");
    jestCli = path.join(path.dirname(jestPkg), "bin", "jest.js");
  } catch {
    jestCli = "";
  }
  if (!jestCli || !fs.existsSync(jestCli)) {
    return {
      id: 7,
      name: CHECK_NAMES[7],
      ok: false,
      detail: `${scenarios} 个场景存在，但找不到宿主 jest，无法执行回归`
    };
  }
  const result = spawnSync(
    process.execPath,
    [jestCli, "--rootDir", overlay, "--runInBand", "--silent"],
    {
      cwd: overlay,
      // agent-authored tests run here: never inherit cloud creds.
      env: assertSpawnEnv(sanitizeChildEnv()),
      encoding: "utf8",
      timeout: 180000,
      windowsHide: true,
      shell: false
    }
  );
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  const failedMatch = /Tests?:\s+(\d+) passed,\s+(\d+) failed/.exec(output);
  const totalMatch = /Tests?:\s+(\d+) passed,\s+(\d+) total/.exec(output);
  let passed = 0;
  let failed = 0;
  if (failedMatch) {
    passed = Number(failedMatch[1]);
    failed = Number(failedMatch[2]);
  } else if (totalMatch) {
    passed = Number(totalMatch[1]);
    failed = Math.max(0, Number(totalMatch[2]) - passed);
  }
  // N6: judge by the runner's exit code, never by `passed >= scenario count`
  // (the two are different units and a legal project can have fewer tests).
  const ok = result.status === 0 && failed === 0;
  const executed = features.every((feature) => featureLoadedByTests(overlay, feature));
  const featureSkipped = ok && !executed;
  const featureNote = features.length
    ? executed
      ? ".feature 已由测试加载执行"
      : ".feature 未被任何测试加载执行（skipped，未当作通过）"
    : "";
  return {
    id: 7,
    name: CHECK_NAMES[7],
    ok,
    ...(featureSkipped ? { skipped: true } : {}),
    detail: `场景 ${scenarios}，jest 退出码 ${String(result.status)}，通过 ${passed}，失败 ${failed}${featureNote}`
  };
}

function skipped(id: CageCheckId, blockedAt: number): CageCheck {
  return {
    id,
    name: CHECK_NAMES[id],
    ok: false,
    detail: `未执行：卡在第 ${blockedAt} 道`
  };
}

/**
 * The seven-gate output pipeline. Checks 1–4 are pure machine checks on the
 * payload; checks 5–7 run the patch on an isolated overlay copy so the real
 * project is never touched unless every gate passes.
 */
export async function runCage(spec: CageSpec, patch: Patch, projectRoot: string): Promise<CageCheck[]> {
  const results: CageCheck[] = [];
  const structural = checkStructure(patch);
  results.push(structural);
  if (!structural.ok) {
    for (const id of [2, 3, 4, 5, 6, 7] as CageCheckId[]) {
      results.push(skipped(id, 1));
    }
    return results;
  }

  const scope = checkScope(spec, patch);
  results.push(scope);
  if (!scope.ok) {
    for (const id of [3, 4, 5, 6, 7] as CageCheckId[]) {
      results.push(skipped(id, 2));
    }
    return results;
  }

  const mechanism = checkMechanism(spec, patch);
  results.push(mechanism);
  if (!mechanism.ok) {
    for (const id of [4, 5, 6, 7] as CageCheckId[]) {
      results.push(skipped(id, 3));
    }
    return results;
  }

  const dependencies = checkDependencies(spec, patch, projectRoot);
  results.push(dependencies);
  if (!dependencies.ok) {
    for (const id of [5, 6, 7] as CageCheckId[]) {
      results.push(skipped(id, 4));
    }
    return results;
  }

  const overlay = buildOverlay(projectRoot, patch);
  try {
    const types = checkTypes(patch, overlay);
    results.push(types);
    if (!types.ok) {
      results.push(skipped(6, 5), skipped(7, 5));
      return results;
    }
    const runtime = await checkRuntime(spec, patch, overlay);
    results.push(runtime);
    if (!runtime.ok) {
      results.push(skipped(7, 6));
      return results;
    }
    results.push(checkTests(overlay));
    return results;
  } finally {
    fs.rmSync(overlay, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

export interface CageRetryResult {
  patch: Patch | null;
  checks: CageCheck[];
  attempts: number;
  needsRetry: boolean;
}

/**
 * Check #1 only: malformed output gets a corrective retry (≤3) with a valid
 * example attached. If it still cannot produce a valid patch, hand back null.
 */
export async function runCageWithRetry(
  spec: CageSpec,
  produce: (attempt: number, example: string, lastError: string) => Promise<unknown>,
  projectRoot: string,
  maxAttempts = 3
): Promise<CageRetryResult> {
  let lastChecks: CageCheck[] = [];
  let lastError = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const raw = await produce(attempt, PATCH_EXAMPLE, lastError);
    const patch = raw as Patch;
    const checks = await runCage(spec, patch, projectRoot);
    lastChecks = checks;
    if (checks[0]?.ok) {
      return { patch, checks, attempts: attempt, needsRetry: false };
    }
    lastError = checks[0]?.detail ?? "结构不合法";
  }
  return { patch: null, checks: lastChecks, attempts: maxAttempts, needsRetry: true };
}

export interface CageApplyResult {
  checks: CageCheck[];
  ok: boolean;
  blockedAt: CageCheckId | null;
  apply?: WorkApplyResult;
}

function writePatchToWork(projectId: string, runId: string, patch: Patch): void {
  const dir = path.join(workRoot(projectId), runId);
  if (!fs.existsSync(dir)) {
    fail("E_NOT_FOUND", "副本不存在");
  }
  for (const file of patch.files) {
    const target = assertWithin(dir, normalize(file.path));
    if (file.delete === true) {
      fs.rmSync(target, { force: true });
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, String(file.content ?? ""), "utf8");
  }
}

/**
 * Full pipeline: run the seven gates, record every gate on the event stream,
 * and only then write the work copy through `work.apply`. On any failure the
 * real project is untouched and the caller gets the blocking gate.
 */
export async function cageAndApply(params: {
  projectId: string;
  runId: string;
  spec: CageSpec;
  patch: Patch;
}): Promise<CageApplyResult> {
  const root = projectDir(params.projectId);
  const checks = await runCage(params.spec, params.patch, root);
  for (const check of checks) {
    emitEvent(params.projectId, "cage.check", {
      id: check.id,
      key: `cage.check.${check.id}`,
      name: check.name,
      ok: check.ok,
      skipped: check.skipped === true,
      detail: check.detail
    });
  }
  const blocked = checks.find((check) => !check.ok) ?? null;
  if (blocked) {
    emitEvent(params.projectId, "cage.blocked", {
      checkId: blocked.id,
      name: blocked.name,
      detail: blocked.detail,
      checks
    });
    emitEvent(params.projectId, "ai.patch.failed", {
      reason: "cage",
      checkId: blocked.id,
      checks
    });
    return { checks, ok: false, blockedAt: blocked.id };
  }
  writePatchToWork(params.projectId, params.runId, params.patch);
  // N1: pass the patch paths as an explicit write whitelist. workApply refuses
  // to write any diff entry that the patch did not declare (e.g. a deletion the
  // caller tried to smuggle only into the work-copy diff).
  const apply = workApply({
    projectId: params.projectId,
    runId: params.runId,
    checks,
    paths: params.patch.files.map((file) => file.path)
  });
  emitEvent(params.projectId, "cage.passed", { checks });
  return { checks, ok: true, blockedAt: null, apply };
}

/** Small helper used by tests/fixtures to build a patch from raw files. */
export function makePatch(files: Record<string, string>, summary?: string): Patch {
  return {
    files: Object.entries(files).map(([filePath, content]) => ({ path: filePath, content })),
    ...(summary ? { summary } : {})
  };
}

export function tempCageId(): string {
  return randomBytes(4).toString("hex");
}

export function patchFileList(patch: Patch): PatchFile[] {
  return patch.files;
}
