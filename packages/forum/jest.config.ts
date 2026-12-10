const config = {
  maxWorkers: 2, // 16GB 内存防线(2026-11-27): 默认15 worker会打穿内存
    testEnvironment: 'jsdom',
    roots: ['<rootDir>/test'],
    testMatch: ['**/*.test.{ts,tsx}'],
    transform: {
        '^.+\\.tsx?$': ['ts-jest', {
            tsconfig: 'tsconfig.json',
        }],
    },
    moduleNameMapper: {
        '\\.(scss|css)$': '<rootDir>/test/helpers/styleMock.ts',
        '\\.(png|jpg|gif|svg)$': '<rootDir>/test/helpers/fileMock.ts',
        // marked v16 仅发行 ESM（lib/marked.esm.js），ts-jest 的 CJS 运行时无法直接加载。
        // 测试环境改用同版本 UMD 产物（等价实现，非 mock），避免 node_modules 全量转译。
        '^marked$': '<rootDir>/../../node_modules/marked/lib/marked.umd.js',
    },
    setupFilesAfterEnv: ['<rootDir>/test/setup.ts'],
    verbose: true,
};

export default config;
