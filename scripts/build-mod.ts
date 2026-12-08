import * as path from "node:path";
import { pathToFileURL } from "node:url";
import webpack from "webpack";
import type { Configuration } from "webpack";

export async function buildModule(dir: string): Promise<void> {
  const configPath = path.resolve(dir, "webpack.config.ts");
  const loaded = (await import(pathToFileURL(configPath).href)) as {
    default: Configuration;
  };
  await new Promise<void>((resolve, reject) => {
    webpack(loaded.default, (err, stats) => {
      if (err) {
        reject(err);
        return;
      }
      if (stats?.hasErrors()) {
        reject(new Error(stats.toString({ errors: true, warnings: false })));
        return;
      }
      console.log(`[mods] built ${path.basename(dir)}`);
      resolve();
    });
  });
}

async function main(): Promise<void> {
  const target = process.argv[2] ?? ".";
  await buildModule(path.resolve(process.cwd(), target));
}

if (require.main === module) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
