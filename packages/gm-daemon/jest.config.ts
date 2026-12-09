import type { Config } from "jest";

const config: Config = {
  rootDir: __dirname,
  testEnvironment: "node",
  // Real child processes (tsc / jest / hermes stubs / playwright) are heavier
  // than the 5s default; match the root project's timeout.
  // 不放宽到 180s：真正的卡死应该在 60s 内暴露，而不是让测试等 3 分钟。
  testTimeout: 60000,
  // 测试会起真实预览服务（43200-43209）。flow-run-game 成功起服务后没有 stop，
  // 残留会让后续测试连到旧服务读到旧内容 → 随机红。跑完全局清理。
  globalTeardown: "<rootDir>/../../scripts/jest-teardown.ts",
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
