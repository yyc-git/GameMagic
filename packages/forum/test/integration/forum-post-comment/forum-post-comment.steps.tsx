// test-change: 新增评论落 gm_forum_comments_local 套件，未改既有断言
import { defineFeature, loadFeature } from 'jest-cucumber';
import { COLLECTION_NAMES as COL } from '../../../src/types';
import type { ForumPost, PostListResult } from '../../../src/types';

const feature = loadFeature('test/integration/forum-post-comment/forum-post-comment.feature');

// ============================================================
// CloudBase DB Mock — 内存 store，模拟 TDS 行为
// ============================================================

interface Row { _id: string; [key: string]: any }
const stores: Record<string, Row[]> = {};
let idCounter = 1;

function matchesFilter(item: Row, filter: Record<string, unknown>): boolean {
    for (const [key, val] of Object.entries(filter)) {
        if (typeof val === 'object' && val !== null) {
            const op = val as Record<string, unknown>;
            if ('__neq' in op) { if (item[key] === op.__neq) return false; }
            else if ('__gt' in op) { if (!(item[key] > (op.__gt as number))) return false; }
            else if ('__in' in op) { if (!(op.__in as unknown[]).includes(item[key])) return false; }
            else if ('__nin' in op) { if ((op.__nin as unknown[]).includes(item[key])) return false; }
            else if (item[key] !== val) return false;
        } else if (item[key] !== val) {
            return false;
        }
    }
    return true;
}

function makeQuery(collectionName: string, filters: Record<string, unknown>[]) {
    let orderField: string | undefined;
    let orderDir: 'asc' | 'desc' = 'desc';
    let skipCount = 0;
    let limitCount: number | undefined;
    const self: any = {
        where: (filter: Record<string, unknown>) => makeQuery(collectionName, [...filters, filter]),
        orderBy: (field: string, dir: 'asc' | 'desc') => { orderField = field; orderDir = dir || 'desc'; return self; },
        skip: (n: number) => { skipCount = n; return self; },
        limit: (n: number) => { limitCount = n; return self; },
        field: () => self,
        get: () => {
            let rows = [...(stores[collectionName] || [])];
            for (const filter of filters) rows = rows.filter((row) => matchesFilter(row, filter));
            if (orderField) {
                const field = orderField;
                rows.sort((a, b) => {
                    const av = a[field] ?? 0;
                    const bv = b[field] ?? 0;
                    if (av === bv) return 0;
                    return (av > bv ? 1 : -1) * (orderDir === 'asc' ? 1 : -1);
                });
            }
            rows = rows.slice(skipCount, skipCount + (limitCount ?? rows.length));
            return Promise.resolve({ data: rows });
        },
        count: () => {
            let rows = [...(stores[collectionName] || [])];
            for (const filter of filters) rows = rows.filter((row) => matchesFilter(row, filter));
            return Promise.resolve({ total: rows.length });
        },
        add: (data: Record<string, unknown>) => {
            const rows = (stores[collectionName] = stores[collectionName] || []);
            const _id = String(idCounter++);
            rows.push({ ...data, _id });
            return Promise.resolve({ id: _id });
        },
        doc: (id: string) => makeDocRef(collectionName, id),
    };
    return self;
}

function makeDocRef(collectionName: string, docId: string) {
    return {
        get: () => {
            const row = (stores[collectionName] || []).find((item) => item._id === docId);
            return Promise.resolve({ data: row || null });
        },
        update: (data: Record<string, unknown>) => {
            const row = (stores[collectionName] || []).find((item) => item._id === docId);
            if (row) {
                for (const [key, val] of Object.entries(data)) {
                    if (typeof val === 'object' && val !== null && '__inc' in (val as Record<string, unknown>)) {
                        row[key] = (row[key] || 0) + (val as { __inc: number }).__inc;
                    } else {
                        row[key] = val;
                    }
                }
            }
            return Promise.resolve();
        },
        remove: () => {
            const rows = stores[collectionName] || [];
            const idx = rows.findIndex((item) => item._id === docId);
            if (idx !== -1) rows.splice(idx, 1);
            return Promise.resolve();
        },
    };
}

const mockDB = {
    command: {
        inc: (n: number) => ({ __inc: n }),
        neq: (val: unknown) => ({ __neq: val }),
        gt: (val: unknown) => ({ __gt: val }),
        in: (vals: unknown[]) => ({ __in: vals }),
        nin: (vals: unknown[]) => ({ __nin: vals }),
    },
    collection: (name: string) => makeQuery(name, []),
};

jest.mock('../../../src/api/cloudbase', () => ({
    ensureDB: jest.fn(() => Promise.resolve(mockDB)),
    getCurrentUID: jest.fn(() => Promise.resolve('uid-alice')),
    ensureAuthenticated: jest.fn(() => Promise.resolve()),
    initCloudBase: jest.fn(() => Promise.resolve()),
    ensureCollection: jest.fn(() => Promise.resolve(true)),
}));

import { createPost, createComment, getPostList } from '../../../src/api/forumService';

const TAG_ID = 't_disc';
const USERNAME = 'alice';

function resetStores(): void {
    Object.keys(stores).forEach((key) => delete stores[key]);
    idCounter = 1;
    stores[COL.forum_tags] = [{
        _id: TAG_ID,
        name: '讨论',
        color: '#61afef',
        description: '游戏讨论',
        sortOrder: 1,
        postCount: 0,
    }];
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

defineFeature(feature, (test) => {
    let lastPostId = '';
    let lastList: PostListResult | null = null;

    const publish = async (username: string, title: string) => {
        const post: ForumPost = await createPost({
            title,
            content: `${title} 的正文`,
            tagId: TAG_ID,
            contentType: 'markdown',
        }, username);
        lastPostId = post._id!;
        // 确保两帖 createdAt 有可比较的先后，避免同毫秒导致顺序不确定
        await delay(3);
    };

    beforeEach(() => {
        resetStores();
        lastPostId = '';
        lastList = null;
    });

    test('发帖后列表按创建时间倒序返回', ({ given, when, then, and }) => {
        given('论坛数据库为空', () => {
            expect(stores[COL.forum_posts] || []).toHaveLength(0);
        });

        when(/^用户 "([^"]+)" 发布帖子 "([^"]+)"$/, async (username: string, title: string) => {
            await publish(username, title);
        });

        and(/^用户 "([^"]+)" 发布帖子 "([^"]+)"$/, async (username: string, title: string) => {
            await publish(username, title);
        });

        and('用户获取全部帖子列表', async () => {
            lastList = await getPostList({ page: 1, pageSize: 20, orderBy: 'createdAt', orderDir: 'desc' });
        });

        then(/^列表应返回 (\d+) 条帖子$/, (count: string) => {
            expect(lastList).not.toBeNull();
            expect(lastList!.posts).toHaveLength(Number(count));
            expect(lastList!.total).toBe(Number(count));
        });

        and(/^第 (\d+) 条帖子标题应为 "([^"]+)"$/, (index: string, title: string) => {
            expect(lastList!.posts[Number(index) - 1].title).toBe(title);
        });
    });

    test('评论写入 gm_forum_comments_local', ({ given, when, then, and }) => {
        given('论坛数据库为空', () => {
            expect(stores[COL.forum_comments] || []).toHaveLength(0);
        });

        when(/^用户 "([^"]+)" 发布帖子 "([^"]+)"$/, async (username: string, title: string) => {
            const post: ForumPost = await createPost({
                title,
                content: `${title} 的正文`,
                tagId: TAG_ID,
                contentType: 'markdown',
            }, username);
            lastPostId = post._id!;
        });

        and(/^用户 "([^"]+)" 对刚发布的帖子评论 "([^"]+)"$/, async (username: string, content: string) => {
            await createComment({ postId: lastPostId, content }, username);
            // 等待评论写入完成
            await delay(0);
        });

        then(/^gm_forum_comments_local 集合应有 (\d+) 条评论$/, (count: string) => {
            const comments = stores[COL.forum_comments] || [];
            expect(COL.forum_comments).toBe('gm_forum_comments_local');
            expect(comments).toHaveLength(Number(count));
        });

        and(/^该评论内容应为 "([^"]+)"$/, (content: string) => {
            const comments = stores[COL.forum_comments] || [];
            expect(comments[0].content).toBe(content);
        });
    });

    test('空库列表返回 total 0 且 posts 为空', ({ given, when, then, and }) => {
        given('论坛数据库为空', () => {
            expect(stores[COL.forum_posts] || []).toHaveLength(0);
            expect(USERNAME).toBe('alice');
        });

        when('用户获取全部帖子列表', async () => {
            lastList = await getPostList({ page: 1, pageSize: 20 });
        });

        then(/^返回的 total 应为 (\d+)$/, (total: string) => {
            expect(lastList).not.toBeNull();
            expect(lastList!.total).toBe(Number(total));
        });

        and('返回的 posts 应为空数组', () => {
            expect(lastList!.posts).toEqual([]);
        });
    });
});
