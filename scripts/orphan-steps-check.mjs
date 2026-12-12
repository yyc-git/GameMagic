#!/usr/bin/env node
/**
 * P0-1 orphan-steps check.
 *
 * A `.steps.ts` / `.steps.tsx` file is bound to a feature through the path passed
 * to `loadFeature(...)` (jest-cucumber). This script resolves that reference to a
 * real `.feature` file and decides whether the feature is *live*.
 *
 * Judgement:
 *   - live feature roots are: `specs/`, `packages/`, `game-modules/`,
 *     `platform-modules/`, `templates/`.
 *   - a reference whose only matching `.feature` lives in an archived notes
 *     change set (`笔记/.../changes/...`) or that has no matching file at all is
 *     an ORPHAN.
 *
 * Exit code: 1 when at least one orphan exists, 0 otherwise.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const repo = process.cwd();
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "dist-portable",
  "build",
  ".git",
  ".tmp",
  "test-results",
  "playwright-report",
  ".opencode-session-meta"
]);

const LIVE_ROOTS = ["specs", "packages", "game-modules", "platform-modules", "templates"].map(
  (dir) => path.join(repo, dir)
);

function isWithin(target, root) {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function isLive(featurePath) {
  return LIVE_ROOTS.some((root) => isWithin(featurePath, root));
}

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

const allFiles = walk(repo, []);

const featureIndex = new Map();
for (const file of allFiles) {
  if (!file.endsWith(".feature")) {
    continue;
  }
  const base = path.basename(file);
  const list = featureIndex.get(base) ?? [];
  list.push(file);
  featureIndex.set(base, list);
}

// Mark string / comment spans so a `loadFeature(...)` that only appears inside a
// test fixture string (e.g. cage.steps.ts) is not mistaken for a real binding.
// Returns two arrays: `code[i]` true when char i is executable code, and
// `literalOnly[i]` true when char i is a string/comment that STARTED at i (used
// to skip trailing comments when scoping a call).
function buildCodeMask(text) {
  const inLiteral = new Array(text.length).fill(false);
  const startsAt = new Array(text.length).fill(false);
  let i = 0;
  let state = null;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (state) {
      if (state === "//") {
        inLiteral[i] = true;
        if (c === "\n") {
          state = null;
        }
      } else if (state === "/*") {
        inLiteral[i] = true;
        if (c === "*" && n === "/") {
          inLiteral[i + 1] = true;
          i += 2;
          state = null;
          continue;
        }
      } else if (c === "\\") {
        inLiteral[i] = true;
        inLiteral[i + 1] = true;
        i += 2;
        continue;
      } else {
        inLiteral[i] = true;
        if (c === state) {
          state = null;
        }
      }
      i += 1;
      continue;
    }
    if (c === "/" && n === "/") {
      inLiteral[i] = true;
      inLiteral[i + 1] = true;
      i += 2;
      state = "//";
      continue;
    }
    if (c === "/" && n === "*") {
      inLiteral[i] = true;
      inLiteral[i + 1] = true;
      i += 2;
      state = "/*";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      inLiteral[i] = true;
      startsAt[i] = true;
      i += 1;
      state = c;
      continue;
    }
    i += 1;
  }
  return { inLiteral, startsAt };
}

/**
 * Return the code side of real, top-level `loadFeature(...)` calls. A call is
 * real when its `loadFeature` token is executable code. The argument span is
 * scanned depth-aware while ignoring string contents (but keeping their text) so
 * a fixture's embedded `path.join(...)` does not leak into the result.
 */
function extractLoadFeatureArgs(text) {
  const args = [];
  const { inLiteral } = buildCodeMask(text);
  let from = 0;
  while (true) {
    const start = text.indexOf("loadFeature", from);
    if (start < 0) {
      break;
    }
    from = start + "loadFeature".length;
    const prev = start > 0 ? text[start - 1] : "";
    if (/[A-Za-z0-9_$]/.test(prev) || inLiteral[start]) {
      continue;
    }
    let open = start + "loadFeature".length;
    while (open < text.length && /\s/.test(text[open])) {
      open += 1;
    }
    if (text[open] !== "(") {
      continue;
    }
    let depth = 0;
    let close = -1;
    let inString = null;
    for (let i = open; i < text.length; i += 1) {
      const c = text[i];
      if (inString) {
        if (c === "\\") {
          i += 1;
        } else if (c === inString) {
          inString = null;
        }
        continue;
      }
      if (c === '"' || c === "'" || c === "`") {
        inString = c;
        continue;
      }
      if (inLiteral[i]) {
        // A comment or non-code span between the parens: ignore its brackets.
        continue;
      }
      if (c === "(") {
        depth += 1;
      } else if (c === ")") {
        depth -= 1;
        if (depth === 0) {
          close = i;
          break;
        }
      }
    }
    if (close < 0) {
      break;
    }
    args.push(text.slice(open + 1, close));
    from = close + 1;
  }
  return args;
}

/** Extract `.feature` string literals from a single loadFeature argument span. */
function featureLiteralsOf(argText) {
  const sources = [];
  let i = 0;
  while (i < argText.length) {
    const c = argText[i];
    if (c !== '"' && c !== "'" && c !== "`") {
      i += 1;
      continue;
    }
    const quote = c;
    let j = i + 1;
    let value = "";
    while (j < argText.length && argText[j] !== quote) {
      if (argText[j] === "\\") {
        value += argText[j + 1] ?? "";
        j += 2;
        continue;
      }
      value += argText[j];
      j += 1;
    }
    sources.push(value);
    i = j + 1;
  }
  const literals = new Set();
  for (const value of sources) {
    if (/\.feature$/.test(value)) {
      literals.add(value);
      continue;
    }
    const embedded = value.match(/[^"'`\s]+\.feature/);
    if (embedded) {
      literals.add(embedded[0]);
    }
  }
  return literals;
}

/**
 * Find `.feature` string literals that are real path arguments, not fixture
 * write targets. Lines that build a path for `loadFeature`/`path.join` are kept;
 * anything passed to `writeFileSync`/`writeFile` as a fixture is dropped.
 */
function literalFeaturePaths(text) {
  const { inLiteral, startsAt } = buildCodeMask(text);
  const out = new Set();
  let i = 0;
  while (i < text.length) {
    if (!startsAt[i]) {
      i += 1;
      continue;
    }
    const quote = text[i];
    let j = i + 1;
    let value = "";
    while (j < text.length && text[j] !== quote) {
      if (text[j] === "\\") {
        value += text[j + 1] ?? "";
        j += 2;
        continue;
      }
      value += text[j];
      j += 1;
    }
    if (!/\.feature$/.test(value)) {
      i = j + 1;
      continue;
    }
    const lineStart = text.lastIndexOf("\n", i) + 1;
    const lineEnd = text.indexOf("\n", j);
    const line = text.slice(lineStart, lineEnd < 0 ? text.length : lineEnd);
    if (!/\bwriteFile(Sync)?\b/.test(line)) {
      out.add(value);
    }
    i = j + 1;
  }
  return out;
}

const stepsFiles = allFiles.filter((file) => /\.steps\.tsx?$/.test(file));
const orphans = [];

for (const stepsFile of stepsFiles) {
  const text = fs.readFileSync(stepsFile, "utf8");
  const args = extractLoadFeatureArgs(text);
  const referenced = new Set();
  for (const arg of args) {
    for (const literal of featureLiteralsOf(arg)) {
      referenced.add(literal);
    }
  }

  // Fall back to any real `.feature` path argument (e.g. `path.join(...,
  // "sample.feature")`) when `loadFeature(...)` itself hands back an expression
  // that is not a plain literal. We ignore `.feature` names that only appear as
  // the target of an `fs.writeFileSync` (test fixtures), since those are not
  // bindings to an on-disk spec.
  if (referenced.size === 0) {
    for (const literal of literalFeaturePaths(text)) {
      referenced.add(literal);
    }
  }

  const reasons = [];
  if (referenced.size === 0) {
    reasons.push("no loadFeature(...) .feature reference found");
  }

  for (const ref of referenced) {
    const base = path.basename(ref);
    const matches = (featureIndex.get(base) ?? []).filter((file) => fs.existsSync(file));
    if (matches.length === 0) {
      // Only report a missing file when it looks like a real in-repo spec path
      // (does not start with `.`); a fixture path such as `./.../sample.feature`
      // is generated at test time and is not a bound feature.
      if (!/^\./.test(ref) && !/\/\./.test(ref)) {
        reasons.push(`missing feature: ${base}`);
      }
      continue;
    }
    if (!matches.some(isLive)) {
      const where = matches
        .map((file) => path.relative(repo, file).split(path.sep).join("/"))
        .join(", ");
      reasons.push(`archived-only feature: ${base} (${where})`);
    }
  }

  if (reasons.length > 0) {
    orphans.push({
      file: path.relative(repo, stepsFile).split(path.sep).join("/"),
      reasons
    });
  }
}

if (orphans.length > 0) {
  console.error(
    `FAIL orphan-steps: ${orphans.length} of ${stepsFiles.length} steps file(s) have no live bound feature`
  );
  for (const orphan of orphans) {
    console.error(` - ${orphan.file}`);
    for (const reason of orphan.reasons) {
      console.error(`     ${reason}`);
    }
  }
  process.exit(1);
}

console.log(
  `PASS orphan-steps: all ${stepsFiles.length} steps files bind to a live feature`
);
