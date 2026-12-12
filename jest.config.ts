import type { Config } from "jest";

const config: Config = {
  testTimeout: 60000,
  projects: [
    "<rootDir>/packages/gm-protocol/jest.config.ts",
    "<rootDir>/packages/gm-kernel/jest.config.ts",
    "<rootDir>/packages/gm-game-kernel/jest.config.ts",
    "<rootDir>/packages/gm-daemon/jest.config.ts",
    "<rootDir>/packages/gm-ui/jest.config.ts"
  ]
};

export default config;
