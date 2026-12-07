import * as fs from "node:fs";
import * as path from "node:path";

const root = process.cwd();
const required = [
  "package.json",
  "lerna.json",
  "tsconfig.json",
  "packages/gm-kernel/package.json",
  "packages/gm-kernel/tsconfig.json",
  "packages/gm-daemon/package.json",
  "packages/gm-daemon/tsconfig.json",
  "packages/gm-ui/package.json",
  "packages/gm-ui/tsconfig.json",
  "packages/gm-shared/package.json",
  "packages/gm-shared/tsconfig.json",
  "game-modules/game-ui-home/module.json",
  "platform-modules/flow-new-game/module.json",
  "platform-modules/flow-new-game/index.js",
  "platform-modules/flow-run-game/module.json",
  "platform-modules/flow-run-game/index.js",
  "platform-modules/flow-deploy/module.json",
  "platform-modules/flow-deploy/index.js",
  "templates/game-scaffold/package.json",
  "templates/game-scaffold/index.html",
  "templates/game-scaffold/server.cjs",
  "templates/game-scaffold/README.md",
  "templates/game-scaffold/game-modules/game-ui-home/module.json",
  "scripts/verify-skeleton.mjs",
  "scripts/verify-flow.mjs",
  "scripts/verify-kernel-boundary.mjs",
  "scripts/verify-e2e.mjs"
];

const missing = required.filter((relative) => !fs.existsSync(path.join(root, relative)));

if (missing.length) {
  console.error("FAIL skeleton: missing entries");
  for (const item of missing) {
    console.error(" - " + item);
  }
  process.exit(1);
}

const packages = ["gm-kernel", "gm-daemon", "gm-ui", "gm-shared"];
const badPackages = packages.filter((name) => {
  const dir = path.join(root, "packages", name);
  return !fs.existsSync(path.join(dir, "package.json")) || !fs.existsSync(path.join(dir, "tsconfig.json"));
});

if (badPackages.length) {
  console.error("FAIL skeleton: packages missing package.json or tsconfig.json");
  for (const item of badPackages) {
    console.error(" - packages/" + item);
  }
  process.exit(1);
}

console.log("PASS skeleton: " + required.length + " entries and " + packages.length + " packages present");
