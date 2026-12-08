module.exports = {
  rootDir: __dirname,
  testEnvironment: "node",
  testMatch: ["<rootDir>/test/**/*.test.ts"],
  moduleNameMapper: {
    "^gm-protocol$": "<rootDir>/../gm-protocol/src/index.ts",
    "^gm-kernel$": "<rootDir>/../gm-kernel/src/index.ts",
    "^gm-shared$": "<rootDir>/../gm-shared/src/index.ts"
  },
  transform: {
    "^.+\\.tsx?$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.json", diagnostics: { ignoreCodes: [151002] } }]
  }
};
