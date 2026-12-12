#!/usr/bin/env node
/**
 * P0-3 module-purity check.
 *
 * A platform module is data + assets; its `src/` must never carry hand-written
 * TypeScript. The observable contract lives in `module.json`; anything under
 * `platform-modules/<id>/src/` that is not `.json` is a code leak (an `index.ts`
 * shell that hides behaviour the loader should own).
 *
 * Judgement: every regular file under `platform-modules/<id>/src/` must end with
 * `.json`. Any other file (`.ts`, `.tsx`, `.js`, ...) is a violation.
 *
 * Exit code: 1 when at least one violation exists, 0 otherwise.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const repo = process.cwd();
const modulesRoot = path.join(repo, "platform-modules");

function walk(dir, out) {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

const modules = fs.existsSync(modulesRoot)
  ? fs
      .readdirSync(modulesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  : [];

const violations = [];
for (const id of modules) {
  const srcDir = path.join(modulesRoot, id, "src");
  for (const file of walk(srcDir, [])) {
    if (file.endsWith(".json")) {
      continue;
    }
    violations.push(path.relative(repo, file).split(path.sep).join("/"));
  }
}

if (violations.length > 0) {
  console.error(
    `FAIL module-purity: ${violations.length} non-.json file(s) under platform-modules/*/src`
  );
  for (const file of violations) {
    console.error(` - ${file}`);
  }
  process.exit(1);
}

console.log(
  `PASS module-purity: ${modules.length} platform module(s) have only .json under src/`
);
