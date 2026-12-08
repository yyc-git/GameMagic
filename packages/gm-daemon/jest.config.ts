import type { Config } from "jest";

const config: Config = {
  rootDir: __dirname,
  testEnvironment: "node",
  testMatch: ["<rootDir>/test/**/*.test.ts", "<rootDir>/test/**/*.steps.ts"],
  moduleNameMapper: {
    "^gm-protocol$": "<rootDir>/../gm-protocol/src/index.ts",
    "^gm-kernel$": "<rootDir>/../gm-kernel/src/index.ts",
    "^gm-shared$": "<rootDir>/../gm-shared/src/index.ts",
    "^gm-ui/(.*)$": "<rootDir>/../gm-ui/$1"
  },
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      { tsconfig: "<rootDir>/tsconfig.json", diagnostics: { ignoreCodes: [151002] } }
    ]
  }
};

export default config;
