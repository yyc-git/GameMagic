import { build } from "esbuild";
import * as path from "node:path";

const repo = process.cwd();
const scaffold = path.join(repo, "asset-lib", "template", "game-scaffold", "files");

async function main(): Promise<void> {
  await build({
    entryPoints: [path.join(scaffold, "src", "server.ts")],
    outfile: path.join(scaffold, "dist", "server.js"),
    platform: "node",
    format: "cjs",
    target: ["node18"],
    bundle: true,
    logLevel: "info"
  });
  console.log("[templates] built dist/server.js");
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
