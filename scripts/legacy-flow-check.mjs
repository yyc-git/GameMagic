#!/usr/bin/env node
/**
 * P0-4a legacy-flow check.
 *
 * v0.2c replaces the `flow-*` platform modules with `platform-*` modules driven
 * by `gm-flow-runtime`. No `flow-*` directory may remain under
 * `platform-modules/` once the parity proof (flow-parity-check.mjs) holds.
 *
 * Judgement: any `platform-modules/flow-*` directory is a violation.
 *
 * Exit code: 1 when at least one violation exists, 0 otherwise.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const repo = process.cwd();
const modulesRoot = path.join(repo, "platform-modules");

const dirs = fs.existsSync(modulesRoot)
  ? fs
      .readdirSync(modulesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  : [];

const legacy = dirs.filter((name) => name.startsWith("flow-")).sort();

if (legacy.length > 0) {
  console.error(
    `FAIL legacy-flow: ${legacy.length} legacy flow-* module(s) still under platform-modules/`
  );
  for (const name of legacy) {
    console.error(` - platform-modules/${name}`);
  }
  process.exit(1);
}

console.log(`PASS legacy-flow: no flow-* modules under platform-modules/`);
