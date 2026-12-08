import type { Config } from "jest";

const config: Config = {
  rootDir: __dirname,
  testEnvironment: "jsdom",
  testMatch: ["<rootDir>/test/**/*.test.tsx", "<rootDir>/test/**/*.test.ts"],
  setupFilesAfterEnv: ["<rootDir>/test/setup.ts"],
  moduleNameMapper: {
    "^gm-protocol$": "<rootDir>/../gm-protocol/src/index.ts",
    "^gm-shared$": "<rootDir>/../gm-shared/src/index.ts",
    "\\.css$": "<rootDir>/test/style-stub.ts"
  },
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      { tsconfig: "<rootDir>/tsconfig.jest.json", diagnostics: { ignoreCodes: [151002] } }
    ]
  }
};

export default config;
