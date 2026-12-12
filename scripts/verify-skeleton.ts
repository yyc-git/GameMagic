import * as fs from "node:fs";
import * as path from "node:path";

const root = process.cwd();
const required = [
  "package.json",
  "tsconfig.json",
  "tsconfig.scripts.json",
  "jest.config.ts",
  "packages/gm-protocol/package.json",
  "packages/gm-protocol/tsconfig.json",
  "packages/gm-kernel/package.json",
  "packages/gm-kernel/tsconfig.json",
  "packages/gm-daemon/package.json",
  "packages/gm-daemon/tsconfig.json",
  "packages/gm-ui/package.json",
  "packages/gm-ui/tsconfig.json",
  "packages/gm-shared/package.json",
  "packages/gm-shared/tsconfig.json",
  "packages/gm-game-protocol/package.json",
  "packages/gm-game-protocol/tsconfig.json",
  "packages/gm-game-protocol-page/package.json",
  "packages/gm-game-protocol-page/tsconfig.json",
  "packages/gm-game-protocol-logic/package.json",
  "packages/gm-game-protocol-logic/tsconfig.json",
  "game-modules/game-ui-home/module.json",
  "platform-modules/platform-project/module.json",
  "platform-modules/platform-project/src/module.json",
  "platform-modules/platform-edit/module.json",
  "platform-modules/platform-edit/src/module.json",
  "platform-modules/platform-run/module.json",
  "platform-modules/platform-run/src/module.json",
  "asset-lib/template/game-scaffold/asset.json",
  "asset-lib/template/game-scaffold/files/package.json",
  "asset-lib/template/game-scaffold/files/index.html",
  "asset-lib/template/game-scaffold/files/src/server.ts",
  "asset-lib/template/game-scaffold/files/README.md",
  "asset-lib/template/game-scaffold/files/game-modules/game-ui-home/module.json",
  "scripts/spec-sanity-check.ts"
];

const missing = required.filter((relative) => !fs.existsSync(path.join(root, relative)));

if (missing.length) {
  console.error("FAIL skeleton: missing entries");
  for (const item of missing) {
    console.error(" - " + item);
  }
  process.exit(1);
}

const assetManifestPath = path.join(root, "asset-lib/template/game-scaffold/asset.json");
let assetManifest: { id?: unknown };
try {
  assetManifest = JSON.parse(fs.readFileSync(assetManifestPath, "utf8")) as { id?: unknown };
} catch {
  console.error("FAIL skeleton: cannot parse asset-lib/template/game-scaffold/asset.json");
  process.exit(1);
}
if (assetManifest.id !== "template.GameScaffold") {
  console.error(
    `FAIL skeleton: asset-lib/template/game-scaffold/asset.json id is ${JSON.stringify(
      assetManifest.id
    )}, expected "template.GameScaffold"`
  );
  process.exit(1);
}

const packages = [
  "gm-protocol",
  "gm-kernel",
  "gm-game-kernel",
  "gm-game-protocol",
  "gm-game-protocol-page",
  "gm-game-protocol-logic",
  "gm-daemon",
  "gm-ui",
  "gm-shared"
];
const badPackages = packages.filter((name) => {
  const dir = path.join(root, "packages", name);
  return (
    !fs.existsSync(path.join(dir, "package.json")) ||
    !fs.existsSync(path.join(dir, "tsconfig.json"))
  );
});

if (badPackages.length) {
  console.error("FAIL skeleton: packages missing package.json or tsconfig.json");
  for (const item of badPackages) {
    console.error(" - packages/" + item);
  }
  process.exit(1);
}

console.log(
  "PASS skeleton: " + required.length + " entries and " + packages.length + " packages present"
);
