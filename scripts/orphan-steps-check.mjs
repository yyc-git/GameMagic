#!/usr/bin/env node
/**
 * orphan-steps check (aligned with GTS-Play layout).
 *
 * Standard layout per package:
 *   packages/<pkg>/test/features/<name>.feature
 *   packages/<pkg>/test/step-definitions/<name>.steps.ts(x)
 *
 * Judgement:
 *   - every steps file under `test/step-definitions/` must have a same-named
 *     `.feature` under `test/features/`;
 *   - every feature under `test/features/` must have a same-named steps file;
 *   - legacy nested suites (e.g. forum `test/integration/**`) must keep a
 *     same-named `.feature` next to the steps file.
 *
 * Exit code: 1 when at least one orphan exists, 0 otherwise.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const repo = process.cwd();
const packagesRoot = path.join(repo, "packages");

function isSteps(name) {
  return /\.steps\.tsx?$/.test(name);
}

function baseOf(name) {
  return name.replace(/\.steps\.tsx?$/, "").replace(/\.feature$/, "");
}

function stepsIn(dir, out = []) {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "__snapshots__") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      stepsIn(full, out);
    } else if (isSteps(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function featuresIn(dir, out = []) {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      featuresIn(full, out);
    } else if (entry.name.endsWith(".feature")) {
      out.push(full);
    }
  }
  return out;
}

function hasStepsFor(featuresDir, base) {
  const stepsDir = path.join(path.dirname(featuresDir), "step-definitions");
  return (
    fs.existsSync(path.join(stepsDir, `${base}.steps.ts`)) ||
    fs.existsSync(path.join(stepsDir, `${base}.steps.tsx`))
  );
}

const packages = fs.existsSync(packagesRoot)
  ? fs
      .readdirSync(packagesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  : [];

const orphans = [];
let pairCount = 0;

for (const pkg of packages) {
  const testDir = path.join(packagesRoot, pkg, "test");
  if (!fs.existsSync(testDir)) {
    continue;
  }
  const featuresDir = path.join(testDir, "features");
  const stepsDir = path.join(testDir, "step-definitions");

  if (fs.existsSync(stepsDir)) {
    for (const entry of fs.readdirSync(stepsDir)) {
      if (!isSteps(entry)) {
        continue;
      }
      const base = baseOf(entry);
      const feature = path.join(featuresDir, `${base}.feature`);
      if (!fs.existsSync(feature)) {
        orphans.push({
          file: path.relative(repo, path.join(stepsDir, entry)).split(path.sep).join("/"),
          reasons: [`missing paired feature: test/features/${base}.feature`]
        });
      } else {
        pairCount += 1;
      }
    }
  }

  for (const feature of featuresIn(featuresDir)) {
    const base = baseOf(path.basename(feature));
    if (!hasStepsFor(featuresDir, base)) {
      orphans.push({
        file: path.relative(repo, feature).split(path.sep).join("/"),
        reasons: [`missing paired steps: test/step-definitions/${base}.steps.ts(x)`]
      });
    }
  }

  // Legacy nested suites: feature sits next to its steps file.
  for (const stepsFile of stepsIn(testDir)) {
    if (path.dirname(stepsFile) === stepsDir) {
      continue;
    }
    const base = baseOf(path.basename(stepsFile));
    const localFeature = path.join(path.dirname(stepsFile), `${base}.feature`);
    const standardFeature = path.join(featuresDir, `${base}.feature`);
    if (!fs.existsSync(localFeature) && !fs.existsSync(standardFeature)) {
      orphans.push({
        file: path.relative(repo, stepsFile).split(path.sep).join("/"),
        reasons: [`no same-named feature beside steps or under test/features`]
      });
    }
  }
}

if (orphans.length > 0) {
  console.error(`FAIL orphan-steps: ${orphans.length} orphan(s)`);
  for (const orphan of orphans) {
    console.error(` - ${orphan.file}`);
    for (const reason of orphan.reasons) {
      console.error(`     ${reason}`);
    }
  }
  process.exit(1);
}

console.log(
  `PASS orphan-steps: ${pairCount} step-definition/feature pair(s) matched under packages/*/test`
);
