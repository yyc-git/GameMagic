import { build } from "esbuild";
import * as fs from "node:fs";
import * as path from "node:path";

const here = __dirname;
const outdir = path.join(here, "dist");

fs.rmSync(outdir, { recursive: true, force: true });
fs.mkdirSync(outdir, { recursive: true });

build({
  absWorkingDir: here,
  entryPoints: [path.join(here, "src", "main.tsx")],
  bundle: true,
  outfile: path.join(outdir, "app.js"),
  format: "esm",
  platform: "browser",
  target: ["es2020"],
  logLevel: "info"
})
  .then(() => {
    fs.copyFileSync(path.join(here, "src", "style.css"), path.join(outdir, "app.css"));
    fs.copyFileSync(path.join(here, "index.html"), path.join(outdir, "index.html"));
    console.log("[gm-ui] built to", outdir);
  })
  .catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
