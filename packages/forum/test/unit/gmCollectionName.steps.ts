import { defineFeature, loadFeature } from 'jest-cucumber';
import { getCollectionName } from '../../src/api/config';
import { COLLECTION_NAMES } from '../../src/types';

const feature = loadFeature('test/unit/gmCollectionName.feature');

type Resolver = (
    baseName: string,
    options?: { isLocal?: boolean; testEnv?: boolean },
) => string;

const resolve = getCollectionName as unknown as Resolver;

defineFeature(feature, (test) => {
    test('生产环境解析为 gm_forum_ 前缀', ({ given, when, then }) => {
        let result = '';

        given('使用生产分支解析', () => {
            // 通过测试注入位指定「非本地 + 非测试」分支
        });

        when(/^解析 "([^"]+)"$/, (baseName: string) => {
            result = resolve(baseName, { isLocal: false, testEnv: false });
        });

        then(/^结果应为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
            expect(result).not.toBe('forum_posts');
        });
    });

    test('本地环境解析为 gm_forum_ 且带 _local 后缀', ({ given, when, then }) => {
        let result = '';

        given('使用本地分支解析', () => {
            // 通过测试注入位指定「本地」分支
        });

        when(/^解析 "([^"]+)"$/, (baseName: string) => {
            result = resolve(baseName, { isLocal: true, testEnv: true });
        });

        then(/^结果应为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });
    });

    test('测试环境强制生产名时熔断', ({ given, when, then, and }) => {
        let thrown: Error | null = null;

        given('使用生产分支并在测试环境解析', () => {
            // 非本地 + 测试环境 = 熔断分支
        });

        when(/^解析 "([^"]+)"$/, (baseName: string) => {
            try {
                resolve(baseName, { isLocal: false, testEnv: true });
            } catch (e) {
                thrown = e as Error;
            }
        });

        then('应抛出异常', () => {
            expect(thrown).toBeInstanceOf(Error);
        });

        and(/^异常信息应包含 "([^"]+)"$/, (fragment: string) => {
            expect(thrown?.message).toContain(fragment);
        });
    });

    test('COLLECTION_NAMES 的 9 个集合全部使用新前缀', ({ when, then, and }) => {
        let values: string[] = [];

        when('读取 COLLECTION_NAMES 的全部值', () => {
            values = Object.values(COLLECTION_NAMES);
        });

        then(/^值的数量应为 (\d+)$/, (count: string) => {
            expect(values).toHaveLength(Number(count));
        });

        and(/^每个值都应以 "([^"]+)" 开头$/, (prefix: string) => {
            for (const value of values) {
                expect(value.startsWith(prefix)).toBe(true);
            }
        });
    });
});
