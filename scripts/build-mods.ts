import * as fs from "node:fs";
import * as path from "node:path";
import { buildModule } from "./build-mod";

const repo = process.cwd();
const roots = [path.join(repo, "platform-modules"), path.join(repo, "game-modules")];

async function main(): Promise<void> {
  const dirs: string[] = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) {
      continue;
    }
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }
      const dir = path.join(root, entry.name);
      if (fs.existsSync(path.join(dir, "webpack.config.ts"))) {
        dirs.push(dir);
      }
    }
  }
  dirs.sort();
  for (const dir of dirs) {
    await buildModule(dir);
  }
  console.log(`[mods] built ${dirs.length} modules`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
