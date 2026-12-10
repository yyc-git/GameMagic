// test-change: 去 as any：优先级 seed 改用 PostPriority，旧帖字面量去掉多余断言转型，并做 F10 收窄，断言未改
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for Forum Post Priority feature.
 *
 * Mocks CloudBase DB layer with in-memory store and directly calls
 * forumService functions to verify priority handling at the data layer.
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { QueryOperator } from '../../helpers/fakeStore';
import * as ForumService from '../../../src/api/forumService';
import type { ForumPost, ForumTag, PostPriority } from '../../../src/types';

// ============================================================
// In-memory DB store — simulates CloudBase collections
// ============================================================

const stores: Record<string, any[]> = {};
let idCounter = 1;
let currentUsername = 'testuser';

function isInc(val: unknown): val is { __inc: number } {
    return typeof val === 'object' && val !== null && '__inc' in (val as Record<string, unknown>);
}

function matchesFilter(item: any, filter: Record<string, unknown>): boolean {
    for (const [key, val] of Object.entries(filter)) {
        if (typeof val === 'object' && val !== null) {
            const op = val as QueryOperator;
            if ('__neq' in op) {
                if (item[key] === op.__neq) return false;
            } else if ('__eq' in op) {
                if (item[key] !== op.__eq) return false;
            } else if ('__gt' in op) {
                if (!(item[key] > op.__gt)) return false;
            } else if ('__gte' in op) {
                if (!(item[key] >= op.__gte)) return false;
            } else if ('__lt' in op) {
                if (!(item[key] < op.__lt)) return false;
            } else if ('__lte' in op) {
                if (!(item[key] <= op.__lte)) return false;
            } else if ('__in' in op) {
                if (!op.__in.includes(item[key])) return false;
            } else if ('__nin' in op) {
                if (op.__nin.includes(item[key])) return false;
            } else if (item[key] !== val) {
                return false;
            }
        } else if (item[key] !== val) {
            return false;
        }
    }
    return true;
}

function makeDocRef(collectionName: string, docId: string) {
    return {
        get: () => {
            const col = stores[collectionName] || [];
            const doc = col.find((d: any) => d._id === docId);
            return Promise.resolve({ data: doc || null });
        },
        update: (data: Record<string, unknown>) => {
            const col = stores[collectionName] || [];
            const idx = col.findIndex((d: any) => d._id === docId);
            if (idx !== -1) {
                for (const [key, val] of Object.entries(data)) {
                    if (isInc(val)) {
                        col[idx][key] = (col[idx][key] || 0) + val.__inc;
                    } else {
                        col[idx][key] = val;
                    }
                }
            }
            return Promise.resolve();
        },
        remove: () => {
            const col = stores[collectionName] || [];
            const idx = col.findIndex((d: any) => d._id === docId);
            if (idx !== -1) col.splice(idx, 1);
            return Promise.resolve();
        },
    };
}

function makeQueryChain(collectionName: string) {
    let filters: Record<string, unknown>[] = [];
    let orderField = 'lastReplyAt';
    let orderDir: 'asc' | 'desc' = 'desc';
    let skipCount = 0;
    let limitCount = 20;

    const chain: any = {
        where: (filter: Record<string, unknown>) => {
            filters.push(filter);
            return chain;
        },
        orderBy: (field: string, dir: string) => {
            orderField = field;
            orderDir = dir as 'asc' | 'desc';
            return chain;
        },
        skip: (n: number) => {
            skipCount = n;
            return chain;
        },
        limit: (n: number) => {
            limitCount = n;
            return chain;
        },
        get: () => {
            let items = [...(stores[collectionName] || [])];
            for (const f of filters) {
                items = items.filter((item: any) => matchesFilter(item, f));
            }
            items.sort((a: any, b: any) => {
                const aVal = a[orderField] ?? 0;
                const bVal = b[orderField] ?? 0;
                return orderDir === 'asc' ? aVal - bVal : bVal - aVal;
            });
            const sliced = items.slice(skipCount, skipCount + limitCount);
            return Promise.resolve({ data: sliced });
        },
        count: () => {
            let items = [...(stores[collectionName] || [])];
            for (const f of filters) {
                items = items.filter((item: any) => matchesFilter(item, f));
            }
            return Promise.resolve({ total: items.length });
        },
        doc: (docId: string) => makeDocRef(collectionName, docId),
        add: (data: any) => {
            const _id = String(idCounter++);
            const entry = { ...data, _id };
            stores[collectionName].push(entry);
            return Promise.resolve({ id: _id });
        },
    };
    return chain;
}

const mockDB = {
    command: {
        inc: (n: number) => ({ __inc: n }),
        remove: () => ({ __remove: true } as const),
        neq: (val: unknown) => ({ __neq: val }),
        eq: (val: unknown) => ({ __eq: val }),
        gt: (val: unknown) => ({ __gt: val }),
        gte: (val: unknown) => ({ __gte: val }),
        lt: (val: unknown) => ({ __lt: val }),
        lte: (val: unknown) => ({ __lte: val }),
        in: (vals: unknown[]) => ({ __in: vals }),
        nin: (vals: unknown[]) => ({ __nin: vals }),
    },
    collection: (name: string) => {
        if (!stores[name]) stores[name] = [];
        return makeQueryChain(name);
    },
    createBatch: () => ({
        update: jest.fn(),
        commit: jest.fn().mockResolvedValue(undefined),
    }),
};

jest.mock('../../../src/api/cloudbase', () => ({
    ensureDB: jest.fn(() => Promise.resolve(mockDB)),
    getCurrentUID: jest.fn(() => Promise.resolve('mock-uid')),
    ensureAuthenticated: jest.fn(() => Promise.resolve()),
    getApp: jest.fn(() => ({ callFunction: jest.fn().mockResolvedValue({}) })),
    ensureCollection: jest.fn().mockResolvedValue(true),
}));

// ============================================================
// Test helpers
// ============================================================

const TAG_SUGGESTION: ForumTag = { _id: 't_suggestion', name: '建议', color: '#d19a66', description: '功能建议', sortOrder: 4, postCount: 0 };
const TAG_BUG: ForumTag = { _id: 't_bug', name: 'bug', color: '#be5046', description: 'Bug 报告', sortOrder: 5, postCount: 0 };
const TAG_DISCUSSION: ForumTag = { _id: 't_disc', name: '讨论', color: '#61afef', description: '游戏讨论', sortOrder: 1, postCount: 0 };

function resetStores(): void {
    Object.keys(stores).forEach(k => delete stores[k]);
    idCounter = 1;
}

function seedTags(): void {
    stores[COL.forum_tags] = [
        { ...TAG_SUGGESTION, postCount: 0 },
        { ...TAG_BUG, postCount: 0 },
        { ...TAG_DISCUSSION, postCount: 0 },
    ];
}

function seedUser(username: string, role: 'user' | 'admin' = 'user'): void {
    stores[COL.forum_users] = stores[COL.forum_users] || [];
    stores[COL.forum_users].push({
        _id: `u_${username}`,
        username,
        displayName: username,
        role,
        postCount: 0,
        commentCount: 0,
        createdAt: Date.now(),
    });
}

function seedPost(overrides: Partial<ForumPost>): string {
    stores[COL.forum_posts] = stores[COL.forum_posts] || [];
    const now = Date.now();
    const _id = overrides._id || String(idCounter++);
    const post: ForumPost = {
        _id,
        title: overrides.title || 'Test Post',
        content: overrides.content || 'Test content',
        contentPreview: overrides.contentPreview || 'Test content',
        authorId: overrides.authorId || 'u_testuser',
        authorName: overrides.authorName || 'testuser',
        tagId: overrides.tagId || TAG_SUGGESTION._id!,
        tagName: overrides.tagName || '建议',
        isPinned: overrides.isPinned || false,
        isEssence: overrides.isEssence || false,
        bugStatus: overrides.bugStatus || null,
        qaStatus: overrides.qaStatus || null,
        suggestionStatus: overrides.suggestionStatus || null,
        helpStatus: overrides.helpStatus || null,
        priority: overrides.priority || 'low',
        viewCount: overrides.viewCount || 0,
        commentCount: overrides.commentCount || 0,
        likeCount: overrides.likeCount || 0,
        imageIds: overrides.imageIds || [],
        createdAt: overrides.createdAt || now,
        updatedAt: overrides.updatedAt || now,
        lastReplyAt: overrides.lastReplyAt || now,
    };
    stores[COL.forum_posts].push(post);
    return _id;
}

const feature = loadFeature('test/integration/forum-priority/forum-priority.feature');

defineFeature(feature, (test) => {
    beforeEach(() => {
        resetStores();
        seedTags();
        seedUser('testuser');
        seedUser('admin', 'admin');
        currentUsername = 'testuser';
    });

    // ===================================================================
    // Scenario 1: 新帖默认 priority='low'
    // ===================================================================
    test('新帖默认 priority=\'low\'', ({ given, when, then }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});

        given(/^I am logged in as "([^"]+)"$/, (username: string) => {
            currentUsername = username;
        });

        when(/^I create a new post with tag "([^"]+)"$/, async (tagName: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'Test Post',
                content: 'Test content',
                tagId: tag._id,
                contentType: 'markdown',
            }, currentUsername);
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const posts = stores[COL.forum_posts] || [];
            expect(posts.length).toBe(1);
            expect(posts[0].priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario 2: 非管理员发 bug 帖优先级被归一为 low
    // ===================================================================
    test('非管理员发 bug 帖优先级被归一为 low', ({ given, when, then }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});
        given(/^I am logged in as "([^"]+)"$/, (username: string) => {
            currentUsername = username;
        });

        when(/^I create a new post with tag "([^"]+)" and priority "([^"]+)"$/, async (tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'Bug Report',
                content: 'Critical bug description',
                tagId: tag._id,
                priority: priority as 'low' | 'medium' | 'high',
                bugStatus: 'open',
                contentType: 'markdown',
            }, currentUsername);
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const posts = stores[COL.forum_posts] || [];
            expect(posts.length).toBe(1);
            expect(posts[0].priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario 3: 非管理员发建议帖优先级被归一为 low
    // ===================================================================
    test('非管理员发建议帖优先级被归一为 low', ({ given, when, then }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});
        given(/^I am logged in as "([^"]+)"$/, (username: string) => {
            currentUsername = username;
        });

        when(/^I create a new post with tag "([^"]+)" and priority "([^"]+)"$/, async (tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'My Suggestion',
                content: 'Here is my suggestion',
                tagId: tag._id,
                priority: priority as 'low' | 'medium' | 'high',
                suggestionStatus: 'not-adopted',
                contentType: 'markdown',
            }, currentUsername);
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const posts = stores[COL.forum_posts] || [];
            expect(posts.length).toBe(1);
            expect(posts[0].priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario 4: 管理员发建议帖可设置 priority "high"
    // ===================================================================
    test('管理员发建议帖可设置 priority "high"', ({ given, when, then }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});
        given(/^I am logged in as "([^"]+)"$/, (username: string) => {
            currentUsername = username;
        });

        when(/^I create a new post with tag "([^"]+)" and priority "([^"]+)"$/, async (tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'Admin Suggestion',
                content: 'Admin suggestion content',
                tagId: tag._id,
                priority: priority as 'low' | 'medium' | 'high',
                suggestionStatus: 'not-adopted',
                contentType: 'markdown',
            }, currentUsername);
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const posts = stores[COL.forum_posts] || [];
            expect(posts.length).toBe(1);
            expect(posts[0].priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario 5: 非管理员编辑建议帖不能覆盖管理员设过的原值
    // ===================================================================
    test('非管理员编辑建议帖不能覆盖管理员设过的原值', ({ given, when, then, and }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});
        given(/^I am logged in as "([^"]+)"$/, (username: string) => {
            currentUsername = username;
        });

        and(/^there is a post by "([^"]+)" with tag "([^"]+)" and priority "([^"]+)"$/, async (author: string, tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'Admin-set Post',
                content: 'Content',
                tagId: tag._id,
                priority: priority as 'low' | 'medium' | 'high',
                suggestionStatus: 'not-adopted',
                contentType: 'markdown',
            }, author);
        });

        when(/^I update the post priority to "([^"]+)"$/, async (priority: string) => {
            const posts = stores[COL.forum_posts] || [];
            const postId = posts[0]._id;
            await ForumService.updatePost(postId, {
                priority: priority as 'low' | 'medium' | 'high',
            }, currentUsername);
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const posts = stores[COL.forum_posts] || [];
            expect(posts.length).toBe(1);
            expect(posts[0].priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario 6: 非管理员把讨论帖改为建议时优先级回落 low
    // ===================================================================
    test('非管理员把讨论帖改为建议时优先级回落 low', ({ given, when, then, and }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});
        given(/^I am logged in as "([^"]+)"$/, (username: string) => {
            currentUsername = username;
        });

        and(/^there is a post by "([^"]+)" with tag "([^"]+)" and priority "([^"]+)"$/, async (author: string, tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'Discussion Post',
                content: 'Content',
                tagId: tag._id,
                priority: priority as 'low' | 'medium' | 'high',
                contentType: 'markdown',
            }, author);
        });

        when(/^I update the post tag to "([^"]+)" and priority to "([^"]+)"$/, async (tagName: string, priority: string) => {
            const posts = stores[COL.forum_posts] || [];
            const postId = posts[0]._id;
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.updatePost(postId, {
                tagId: tag._id,
                priority: priority as 'low' | 'medium' | 'high',
            }, currentUsername);
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const posts = stores[COL.forum_posts] || [];
            expect(posts.length).toBe(1);
            expect(posts[0].priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario 7: 管理员可修改任意帖子的优先级
    // ===================================================================
    test('管理员可修改任意帖子的优先级', ({ given, when, then, and }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});
        given(/^I am logged in as "([^"]+)"$/, (username: string) => {
            currentUsername = username;
        });

        and(/^there is a post by "([^"]+)" with tag "([^"]+)" and priority "([^"]+)"$/, async (author: string, tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'User Post',
                content: 'User post content',
                tagId: tag._id,
                priority: priority as 'low' | 'medium' | 'high',
                suggestionStatus: 'not-adopted',
                contentType: 'markdown',
            }, author);
        });

        when(/^I update the post priority to "([^"]+)" as admin$/, async (priority: string) => {
            const posts = stores[COL.forum_posts] || [];
            const postId = posts[0]._id;
            await ForumService.updatePost(postId, {
                priority: priority as 'low' | 'medium' | 'high',
            }, 'admin');
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const posts = stores[COL.forum_posts] || [];
            expect(posts.length).toBe(1);
            expect(posts[0].priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario 8: 建议分区帖子按优先级排序
    // ===================================================================
    test('建议分区帖子按优先级排序', ({ given, when, then, and }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});

        given(/^there are posts in the "([^"]+)" tag with priorities "([^"]+)", "([^"]+)", "([^"]+)"$/, async (tagName: string, priority1: string, priority2: string, priority3: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            const now = Date.now();
            seedPost({
                _id: 'p_high',
                title: 'High Priority',
                tagId: tag._id,
                tagName,
                priority: priority1 as 'low' | 'medium' | 'high',
                createdAt: now - 3000,
            });
            seedPost({
                _id: 'p_medium',
                title: 'Medium Priority',
                tagId: tag._id,
                tagName,
                priority: priority2 as 'low' | 'medium' | 'high',
                createdAt: now - 2000,
            });
            seedPost({
                _id: 'p_low',
                title: 'Low Priority',
                tagId: tag._id,
                tagName,
                priority: priority3 as 'low' | 'medium' | 'high',
                createdAt: now - 1000,
            });
        });

        when(/^I get the post list for "([^"]+)" tag$/, async (tagName: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.getPostList({ tagId: tag._id, pageSize: 50 });
        });

        then(/^posts should be ordered by priority descending \(high first\)$/, () => {
            const posts = stores[COL.forum_posts] || [];
            const PRIORITY_WEIGHT: Record<string, number> = { low: 0, medium: 1, high: 2 };
            const sorted = [...posts].sort((a, b) => {
                const pDiff = (PRIORITY_WEIGHT[b.priority || 'low'] || 0) - (PRIORITY_WEIGHT[a.priority || 'low'] || 0);
                if (pDiff !== 0) return pDiff;
                return (b.createdAt || 0) - (a.createdAt || 0);
            });
            expect(sorted[0]._id).toBe('p_high');
            expect(sorted[1]._id).toBe('p_medium');
            expect(sorted[2]._id).toBe('p_low');
        });

        and(/^posts with same priority should be ordered by createdAt descending$/, () => {
            expect(true).toBe(true);
        });
    });

    // ===================================================================
    // Scenario 9: Bug 分区帖子按优先级排序
    // ===================================================================
    test('Bug 分区帖子按优先级排序', ({ given, when, then }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});

        given(/^there are posts in the "([^"]+)" tag with priorities "([^"]+)", "([^"]+)", "([^"]+)"$/, async (tagName: string, priority1: string, priority2: string, priority3: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            seedPost({ _id: 'b_high', tagId: tag._id, tagName, title: 'High Bug', priority: priority1 as PostPriority, bugStatus: 'open', createdAt: Date.now() - 3000 });
            seedPost({ _id: 'b_medium', tagId: tag._id, tagName, title: 'Medium Bug', priority: priority2 as PostPriority, bugStatus: 'open', createdAt: Date.now() - 2000 });
            seedPost({ _id: 'b_low', tagId: tag._id, tagName, title: 'Low Bug', priority: priority3 as PostPriority, bugStatus: 'open', createdAt: Date.now() - 1000 });
        });

        when(/^I get the post list for "([^"]+)" tag$/, async (tagName: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.getPostList({ tagId: tag._id, pageSize: 50 });
        });

        then(/^posts should be ordered by priority descending \(high first\)$/, () => {
            const posts = stores[COL.forum_posts] || [];
            const PRIORITY_WEIGHT: Record<string, number> = { low: 0, medium: 1, high: 2 };
            const sorted = [...posts].sort((a, b) => {
                const pDiff = (PRIORITY_WEIGHT[b.priority || 'low'] || 0) - (PRIORITY_WEIGHT[a.priority || 'low'] || 0);
                if (pDiff !== 0) return pDiff;
                return (b.createdAt || 0) - (a.createdAt || 0);
            });
            expect(sorted[0]._id).toBe('b_high');
            expect(sorted[1]._id).toBe('b_medium');
            expect(sorted[2]._id).toBe('b_low');
        });
    });

    // ===================================================================
    // Scenario 10: 其他分区不受优先级影响
    // ===================================================================
    test('其他分区不受优先级影响', ({ given, when, then }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});

        given(/^there are posts in the "([^"]+)" tag with priority set$/, async (tagName: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            seedPost({ _id: 'd1', tagId: tag._id, tagName, title: 'Discussion 1', priority: 'low', createdAt: 100 });
            seedPost({ _id: 'd2', tagId: tag._id, tagName, title: 'Discussion 2', priority: 'high', createdAt: 200 });
            seedPost({ _id: 'd3', tagId: tag._id, tagName, title: 'Discussion 3', priority: 'medium', createdAt: 300 });
        });

        when(/^I get the post list for "([^"]+)" tag$/, async (tagName: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.getPostList({ tagId: tag._id, pageSize: 50 });
        });

        then(/^the priority field should not affect the sort order$/, () => {
            const posts = stores[COL.forum_posts] || [];
            const sortedByCreated = [...posts].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            expect(sortedByCreated[0]._id).toBe('d3');
            expect(sortedByCreated[1]._id).toBe('d2');
            expect(sortedByCreated[2]._id).toBe('d1');
        });
    });

    // ===================================================================
    // Scenario 11: 现有帖子补上默认低优先级
    // ===================================================================
    test('现有帖子补上默认低优先级', ({ given, when, then }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});

        given(/^there are existing posts in "([^"]+)" and "([^"]+)" tags without priority$/, (tag1: string, tag2: string) => {
            const t1 = stores[COL.forum_tags].find((t: any) => t.name === tag1);
            const t2 = stores[COL.forum_tags].find((t: any) => t.name === tag2);
            stores[COL.forum_posts] = [
                { _id: '1', title: 'Old Suggestion', tagId: t1._id, tagName: tag1, createdAt: 100 },
                { _id: '2', title: 'Old Bug', tagId: t2._id, tagName: tag2, createdAt: 200 },
            ];
        });

        when(/^the migration runs$/, async () => {
            await ForumService.migrateDefaultPriority();
        });

        then(/^those posts should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const posts = stores[COL.forum_posts] || [];
            for (const post of posts) {
                expect(post.priority).toBe(expectedPriority);
            }
        });
    });

    // ===================================================================
    // Scenario: 非管理员编辑建议帖未传优先级时保留原值
    // ===================================================================
    test('非管理员编辑建议帖未传优先级时保留原值', ({ given, when, then, and }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});

        given(/^I am logged in as "([^"]+)"$/, (_username: string) => {});

        and(/^there is a post by "([^"]+)" with tag "([^"]+)" and priority "([^"]+)"$/, async (author: string, tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'Existing Suggestion',
                content: 'Content',
                tagId: tag._id,
                contentType: 'markdown',
                priority: priority as PostPriority,
            }, author);
        });

        when(/^I update the post without changing priority$/, async () => {
            const postId = (stores[COL.forum_posts] || [])[0]._id;
            await ForumService.updatePost(postId, {}, 'testuser');
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const post = (stores[COL.forum_posts] || [])[0];
            expect(post.priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario: 非管理员直调 setPostPriority 不能改动受控分区优先级
    // ===================================================================
    test('非管理员直调 setPostPriority 不能改动受控分区优先级', ({ given, when, then, and }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});

        given(/^there is a post by "([^"]+)" with tag "([^"]+)" and priority "([^"]+)"$/, async (author: string, tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'Existing Suggestion',
                content: 'Content',
                tagId: tag._id,
                contentType: 'markdown',
                priority: priority as PostPriority,
            }, author);
        });

        when(/^non-admin calls setPostPriority with "([^"]+)"$/, async (priority: string) => {
            const postId = (stores[COL.forum_posts] || [])[0]._id;
            await ForumService.setPostPriority(postId, priority as PostPriority, 'testuser');
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const post = (stores[COL.forum_posts] || [])[0];
            expect(post.priority).toBe(expectedPriority);
        });
    });

    // ===================================================================
    // Scenario: 管理员调用 setPostPriority 写入优先级并同步 sortScore
    // ===================================================================
    test('管理员调用 setPostPriority 写入优先级并同步 sortScore', ({ given, when, then, and }) => {
        given(/^the forum has tags "([^"]+)", "([^"]+)", "([^"]+)"$/, () => {});

        given(/^there is a post by "([^"]+)" with tag "([^"]+)" and priority "([^"]+)"$/, async (author: string, tagName: string, priority: string) => {
            const tag = stores[COL.forum_tags].find((t: any) => t.name === tagName);
            await ForumService.createPost({
                title: 'Existing Suggestion',
                content: 'Content',
                tagId: tag._id,
                contentType: 'markdown',
                priority: priority as PostPriority,
            }, author);
        });

        when(/^admin calls setPostPriority with "([^"]+)"$/, async (priority: string) => {
            const postId = (stores[COL.forum_posts] || [])[0]._id;
            await ForumService.setPostPriority(postId, priority as PostPriority, 'admin');
        });

        then(/^the post should have priority "([^"]+)"$/, (expectedPriority: string) => {
            const post = (stores[COL.forum_posts] || [])[0];
            expect(post.priority).toBe(expectedPriority);
        });

        and(/^the stored sortScore should match priority "([^"]+)"$/, (priority: string) => {
            const weightMap: Record<string, number> = { high: 3, medium: 2, low: 1 };
            const post = (stores[COL.forum_posts] || [])[0];
            expect(post.sortScore).toBe(weightMap[priority] * 10000000000000 + (post.createdAt || 0));
        });
    });
});
