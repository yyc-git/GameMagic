// test-change: 新增集合隔离套件，断言 gm_forum_* 生产名/本地名与测试环境熔断，未改既有断言
import { defineFeature, loadFeature } from 'jest-cucumber';
import { COLLECTION_NAMES } from '../../../src/types';
import { getCollectionName } from '../../../src/api/config';

const feature = loadFeature('test/integration/forum-collection-isolation/forum-collection-isolation.feature');

// 9 个逻辑键（GTS 口径）→ GameMagic 必须解析为 gm_forum_*，与 GTS forum_* 零交集。
const LOGICAL_KEYS = [
    'forum_users',
    'forum_tags',
    'forum_posts',
    'forum_comments',
    'forum_search_index',
    'forum_images',
    'forum_likes',
    'forum_notifications',
    'forum_subscriptions',
] as const;

// GTS 实际使用的裸 forum_* 集合名（真实字面量，不由 LOGICAL_KEYS 自身转换而来）。
const GTS_COLLECTION_NAMES = [
    'forum_users',
    'forum_tags',
    'forum_posts',
    'forum_comments',
    'forum_search_index',
    'forum_images',
    'forum_likes',
    'forum_notifications',
    'forum_subscriptions',
] as const;

defineFeature(feature, (test) => {
    test('9 个逻辑键全部解析为 gm_forum_ 前缀', ({ when, then, and }) => {
        let productionNames: string[] = [];
        let localNames: string[] = [];

        when('解析论坛的 9 个集合逻辑键', () => {
            productionNames = LOGICAL_KEYS.map((key) =>
                getCollectionName(key, { isLocal: false, testEnv: false }),
            );
            localNames = LOGICAL_KEYS.map((key) =>
                getCollectionName(key, { isLocal: true, testEnv: false }),
            );
        });

        then(/^每个生产解析结果都应等于 "([^"]+)" 加逻辑名$/, (prefix: string) => {
            expect(productionNames).toHaveLength(9);
            LOGICAL_KEYS.forEach((key, index) => {
                expect(productionNames[index]).toBe(prefix + key);
            });
        });

        and('生产集合名与 GTS 的 forum_* 集合零交集', () => {
            const gtsCollections = new Set<string>(GTS_COLLECTION_NAMES);
            const intersection = productionNames.filter((name) => gtsCollections.has(name));
            expect(intersection).toEqual([]);
        });

        and('每个本地解析结果都应等于生产名加 "_local" 后缀', () => {
            LOGICAL_KEYS.forEach((key, index) => {
                expect(localNames[index]).toBe(productionNames[index] + '_local');
                // 唯一出口：模块加载期解析结果必须与本地环境解析一致
                expect(COLLECTION_NAMES[key]).toBe(localNames[index]);
            });
        });

        and('测试环境直接解析生产集合名应抛错', () => {
            LOGICAL_KEYS.forEach((key) => {
                expect(() =>
                    getCollectionName(key, { isLocal: false, testEnv: true }),
                ).toThrow(/测试环境禁止使用生产集合/);
            });
        });
    });
});
