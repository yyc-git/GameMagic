#!/usr/bin/env node
/**
 * P0-2 protocol-split check.
 *
 * `packages/gm-protocol` is supposed to hold only kind-agnostic primitives (rpc,
 * events, errors, trace, manifest, stages, constants). A file named after a single
 * platform kind (`platform.ts` -> kinds, `patch.ts` -> edit / cage only) is a
 * violation: the kind contract belongs with the kind's module, not the shared
 * protocol package.
 *
 * Judgement:
 *   - SHARED_FILES is the allowlist of shared, kind-agnostic units.
 *   - SINGLE_KIND_FILES maps a known single-kind file to the kind it serves.
 *   - any *.ts in gm-protocol/src that is neither shared nor the barrel
 *     (index.ts) is reported as a violation.
 *
 * Exit code: 1 when at least one violation exists, 0 otherwise.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const repo = process.cwd();
const srcDir = path.join(repo, "packages", "gm-protocol", "src");

// Kind-agnostic units that may legitimately live in the shared protocol package.
const SHARED_FILES = new Set([
  "index.ts",
  "constants.ts",
  "rpc.ts",
  "events.ts",
  "errors.ts",
  "trace.ts",
  "manifest.ts",
  "stages.ts",
  "mod.ts",
  "agent.ts"
]);

// Files that only serve a single platform kind; these must move out of the
// shared package (to the owning platform module / a kind-specific package).
const SINGLE_KIND_FILES = {
  "platform.ts": "platform.* (kind definitions: platform.project/edit/run, ops, module def)",
  "patch.ts": "platform.edit (patch + cage are edit/cage-only shapes)"
};

const violations = [];
const present = fs.existsSync(srcDir)
  ? fs.readdirSync(srcDir).filter((name) => name.endsWith(".ts")).sort()
  : [];

for (const name of present) {
  if (SHARED_FILES.has(name)) {
    continue;
  }
  const kind = SINGLE_KIND_FILES[name] ?? "single-kind (unclassified)";
  violations.push({
    file: `packages/gm-protocol/src/${name}`,
    kind
  });
}

if (violations.length > 0) {
  console.error(
    `FAIL protocol-split: ${violations.length} single-kind file(s) live in shared packages/gm-protocol/src`
  );
  for (const v of violations) {
    console.error(` - ${v.file}  -> serves ${v.kind}`);
  }
  console.error(
    "   shared allowlist: " + [...SHARED_FILES].sort().join(", ")
  );
  process.exit(1);
}

// Game protocols: shared must not depend on (or mention) kind-specific packages
// or concrete module ids; page/logic may only depend on the shared package.
const gameViolations = [];
const gameSharedDir = path.join(repo, "packages", "gm-game-protocol", "src");
if (fs.existsSync(gameSharedDir)) {
  for (const name of fs.readdirSync(gameSharedDir).filter((entry) => entry.endsWith(".ts"))) {
    const text = fs.readFileSync(path.join(gameSharedDir, name), "utf8");
    if (/(?:from|require\()\s*["']gm-game-protocol-(?:page|logic)["']|["']game-ui-home["']/.test(text)) {
      gameViolations.push(`packages/gm-game-protocol/src/${name} imports a kind-specific package or names a concrete module id`);
    }
  }
}
for (const kindPkg of ["gm-game-protocol-page", "gm-game-protocol-logic"]) {
  const manifestPath = path.join(repo, "packages", kindPkg, "package.json");
  if (!fs.existsSync(manifestPath)) {
    continue;
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  for (const dep of Object.keys(manifest.dependencies ?? {})) {
    if (dep !== "gm-game-protocol") {
      gameViolations.push(`packages/${kindPkg}/package.json depends on ${dep} (only gm-game-protocol allowed)`);
    }
  }
}

if (gameViolations.length > 0) {
  console.error(`FAIL protocol-split: ${gameViolations.length} game-protocol dependency violation(s)`);
  for (const item of gameViolations) {
    console.error(" - " + item);
  }
  process.exit(1);
}

console.log(
  `PASS protocol-split: gm-protocol/src has only kind-agnostic files (${present.length} files); game protocols depend one-way`
);
