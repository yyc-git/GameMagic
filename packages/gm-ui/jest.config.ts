import type { Config } from "jest";

const config: Config = {
  rootDir: __dirname,
  testEnvironment: "jsdom",
  testMatch: [
    "<rootDir>/test/**/*.test.tsx",
    "<rootDir>/test/**/*.test.ts",
    // BDD：steps 直接作为测试文件执行，避免为每个 feature 额外造 .test.tsx 入口
    "<rootDir>/test/**/*.steps.tsx",
    "<rootDir>/test/**/*.steps.ts"
  ],
  setupFilesAfterEnv: ["<rootDir>/test/setup.ts"],
  moduleNameMapper: {
    // gm-ui declares react 18.2 while the test toolchain hoists 18.3 at the
    // repo root; resolving both react and react-dom from one copy prevents the
    // "invalid hook call / multiple React copies" failure.
    "^react$": "<rootDir>/../../node_modules/react",
    "^react/(.*)$": "<rootDir>/../../node_modules/react/$1",
    "^react-dom$": "<rootDir>/../../node_modules/react-dom",
    "^react-dom/(.*)$": "<rootDir>/../../node_modules/react-dom/$1",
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
