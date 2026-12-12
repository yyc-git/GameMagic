import type { Config } from "jest";

const config: Config = {
  rootDir: __dirname,
  testEnvironment: "node",
  testMatch: ["<rootDir>/test/**/*.test.ts", "<rootDir>/test/**/*.steps.ts"],
  moduleNameMapper: {
    "^gm-game-protocol$": "<rootDir>/../gm-game-protocol/src/index.ts",
    "^gm-game-protocol-page$": "<rootDir>/../gm-game-protocol-page/src/index.ts",
    "^gm-game-protocol-logic$": "<rootDir>/../gm-game-protocol-logic/src/index.ts",
    "^gm-protocol$": "<rootDir>/../gm-protocol/src/index.ts",
    "^gm-protocol-edit$": "<rootDir>/../gm-protocol-edit/src/index.ts",
    "^gm-protocol-run$": "<rootDir>/../gm-protocol-run/src/index.ts",
    "^gm-protocol-project$": "<rootDir>/../gm-protocol-project/src/index.ts"
  },
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      { tsconfig: "<rootDir>/tsconfig.json", diagnostics: { ignoreCodes: [151002] } }
    ]
  }
};

export default config;
