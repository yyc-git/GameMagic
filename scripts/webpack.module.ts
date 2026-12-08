import * as path from "node:path";
import type { Configuration } from "webpack";

export function moduleConfig(dir: string): Configuration {
  return {
    mode: "production",
    entry: path.resolve(dir, "src", "index.ts"),
    output: {
      path: path.resolve(dir, "dist", "static", "js"),
      filename: "main.js",
      library: { type: "module" },
      clean: true
    },
    experiments: { outputModule: true },
    resolve: { extensions: [".ts", ".js"] },
    module: {
      rules: [
        {
          test: /\.ts$/,
          use: {
            loader: "ts-loader",
            options: {
              transpileOnly: true,
              compilerOptions: {
                module: "ESNext",
                moduleResolution: "Bundler",
                target: "ES2020"
              }
            }
          },
          exclude: /node_modules/
        }
      ]
    }
  };
}
