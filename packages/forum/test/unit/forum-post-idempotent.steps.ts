// test-change: F10 测试类型收窄：results 改 CreatedDoc[]、in 改 unknown[]，未改既有断言
// 集成测试：真实调用 src/api/forumService.ts 的 createPost，仅通过 __setDBForTest /
// __setUIDProviderForTest 注入内存假 DB 与 UID（DB/鉴权属外部基础设施，不 mock 被测逻辑）。
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { CreatedDoc } from '../helpers/fakeStore';

import { createPost } from '../../src/api/forumService';
import { __setDBForTest, __setUIDProviderForTest, ensureDB } from '../../src/api/cloudbase';
import { COLLECTION_NAMES } from '../../src/types';

const feature = loadFeature('test/unit/forum-post-idempotent.feature');

interface IdemState {
    baseMs: number;
    nowMs: number;
    collections: Map<string, Map<string, any>>;
    counter: number;
    results: CreatedDoc[];
}

function createForumDb(state: IdemState) {
    const getCollection = (name: string) => {
        if (!state.collections.has(name)) state.collections.set(name, new Map());
        return state.collections.get(name) as Map<string, any>;
    };

    const matches = (doc: any, query: any) =>
        Object.keys(query).every((key) => {
            const condition = query[key];
            if (condition && typeof condition === 'object' && '__gt' in condition) {
                return Number(doc[key]) > Number(condition.__gt);
            }
            return doc[key] === condition;
        });

    const db: any = {
        command: {
            gt: (value: number) => ({ __gt: value }),
            gte: (value: any) => ({ __gte: value }),
            in: (values: unknown[]) => ({ __in: values }),
            inc: (value: number) => ({ __inc: value }),
        },
        collection(name: string) {
            const store = getCollection(name);
            return {
                doc(id: string) {
                    return {
                        async get() {
                            const doc = store.get(id);
                            return { data: doc ? [{ ...doc }] : [] };
                        },
                        async set(payload: any) {
                            store.set(id, { ...payload });
                        },
                        async update(patch: any) {
                            const previous = store.get(id) || {};
                            const next: any = { ...previous };
                            Object.keys(patch).forEach((key) => {
                                const value = patch[key];
                                if (value && typeof value === 'object' && '__inc' in value) {
                                    next[key] = Number(next[key] || 0) + Number(value.__inc);
                                } else {
                                    next[key] = value;
                                }
                            });
                            store.set(id, next);
                        },
                        async remove() {
                            store.delete(id);
                        },
                    };
                },
                where(query: any) {
                    let offset = 0;
                    let pageSize = 100;
                    const builder: any = {
                        skip(n: number) {
                            offset = n;
                            return builder;
                        },
                        limit(n: number) {
                            pageSize = n;
                            return builder;
                        },
                        field() {
                            return builder;
                        },
                        async get() {
                            const all = Array.from(store.values()).filter((doc) => matches(doc, query));
                            return { data: all.slice(offset, offset + pageSize) };
                        },
                        async count() {
                            const all = Array.from(store.values()).filter((doc) => matches(doc, query));
                            return { total: all.length };
                        },
                    };
                    return builder;
                },
                async add(payload: any) {
                    state.counter += 1;
                    const id = payload._id || 'doc_' + state.counter;
                    store.set(id, { ...payload, _id: id });
                    return { id };
                },
            };
        },
    };

    return db;
}

function formState(): IdemState {
    return {
        baseMs: 0,
        nowMs: 0,
        collections: new Map(),
        counter: 0,
        results: [],
    };
}

const postStore = (state: IdemState) => state.collections.get(COLLECTION_NAMES.forum_posts) as Map<string, any>;
const userStore = (state: IdemState) => state.collections.get(COLLECTION_NAMES.forum_users) as Map<string, any>;

function seedTag(db: any) {
    db.collection(COLLECTION_NAMES.forum_tags).doc('tag_bug').set({ _id: 'tag_bug', name: 'bug' });
    db.collection(COLLECTION_NAMES.forum_tags).doc('tag_suggestion').set({ _id: 'tag_suggestion', name: 'suggestion' });
}

defineFeature(feature, (test) => {
    const setup = (state: IdemState, given: any) => {
        const db = createForumDb(state);
        given('帖子标签 "bug" 可用', async () => {
            __setDBForTest(db);
            __setUIDProviderForTest(() => Promise.resolve('uid_char123'));
            jest.spyOn(Date, 'now').mockImplementation(() => state.nowMs);
            jest.spyOn(console, 'log').mockImplementation(() => undefined);
            jest.spyOn(console, 'warn').mockImplementation(() => undefined);
            jest.spyOn(console, 'error').mockImplementation(() => undefined);
            const resolved = await ensureDB();
            if (resolved !== db) throw new Error('__setDBForTest 注入未生效，拒绝写库');
            seedTag(db);
        });
    };

    const registerSubmit = (state: IdemState, register: any) => {
        register(/^用户 "(.*)" 在 (\d+) 分钟提交标题 "(.*)" 正文 "(.*)"$/, async (user: string, minutes: string, title: string, content: string) => {
            state.nowMs = state.baseMs + Number(minutes) * 60 * 1000;
            state.results.push(await createPost({ title, content, tagId: 'tag_bug' }, user));
        });
    };
    const registerSubmitToTag = (state: IdemState, register: any) => {
        register(/^用户 "(.*)" 在 (\d+) 分钟于分区 "(.*)" 提交标题 "(.*)" 正文 "(.*)"$/, async (user: string, minutes: string, tagId: string, title: string, content: string) => {
            state.nowMs = state.baseMs + Number(minutes) * 60 * 1000;
            state.results.push(await createPost({ title, content, tagId }, user));
        });
    };
    const registerImageSubmit = (state: IdemState, register: any) => {
        register(/^用户 "(.*)" 在 (\d+) 分钟提交带图正文，标题 "(.*)"，图片地址 "(.*)"$/, async (user: string, minutes: string, title: string, imgUrl: string) => {
            state.nowMs = state.baseMs + Number(minutes) * 60 * 1000;
            state.results.push(await createPost({ title, content: `启动时报错<img src="${imgUrl}">截图`, tagId: 'tag_bug' }, user));
        });
    };

    test('首次发帖写入数据库', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
        registerSubmit(state, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
        then(/^返回的帖子标题应为 "(.*)"$/, (title: string) => {
            expect(state.results[state.results.length - 1].title).toBe(title);
        });
        then('返回的帖子应有非空 _id', () => {
            expect(state.results[state.results.length - 1]._id).toBeTruthy();
        });
        then(/^用户 "(.*)" 的 postCount 应为 (\d+)$/, (username: string, count: string) => {
            const user = Array.from(userStore(state).values()).find((row) => row.username === username);
            expect(user).toBeTruthy();
            expect(user.postCount).toBe(Number(count));
        });
    });

    test('5 分钟内同标题同正文重复提交只保留一条', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
        registerSubmit(state, when);
        registerSubmit(state, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
        then('第二次返回的 _id 应与第一次相同', () => {
            expect(state.results).toHaveLength(2);
            expect(state.results[1]._id).toBe(state.results[0]._id);
        });
        then(/^用户 "(.*)" 的 postCount 应为 (\d+)$/, (username: string, count: string) => {
            const user = Array.from(userStore(state).values()).find((row) => row.username === username);
            expect(user).toBeTruthy();
            expect(user.postCount).toBe(Number(count));
        });
    });

    test('同标题但正文不同允许新增', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
        registerSubmit(state, when);
        registerSubmit(state, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
        then('第二次返回的 _id 应与第一次不同', () => {
            expect(state.results).toHaveLength(2);
            expect(state.results[1]._id).not.toBe(state.results[0]._id);
        });
    });

    test('不同用户同标题同正文允许新增', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
        registerSubmit(state, when);
        registerSubmit(state, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
    });

    test('超过 5 分钟的同标题同正文允许新增', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
        registerSubmit(state, when);
        registerSubmit(state, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
    });

    test('同标题同正文换分区允许新增', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
        registerSubmitToTag(state, when);
        registerSubmitToTag(state, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
        then('第二次返回的 _id 应与第一次不同', () => {
            expect(state.results).toHaveLength(2);
            expect(state.results[1]._id).not.toBe(state.results[0]._id);
        });
    });

    test('存量帖缺 tagId 但 tagName 相同仍判重复', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
        given(/^存在一条缺 tagId 的同分区存量帖，标题 "(.*)" 正文 "(.*)"$/, (title: string, content: string) => {
            if (!state.collections.has(COLLECTION_NAMES.forum_posts)) {
                state.collections.set(COLLECTION_NAMES.forum_posts, new Map());
            }
            postStore(state).set('legacy_post_1', {
                _id: 'legacy_post_1',
                title,
                content,
                authorName: 'Char123',
                tagName: 'bug',
                createdAt: state.baseMs,
            });
        });
        registerSubmit(state, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
        then('返回的 _id 应与存量帖相同', () => {
            expect(state.results).toHaveLength(1);
            expect(state.results[0]._id).toBe('legacy_post_1');
        });
    });

    test('带图重复提交图片地址不同仍判为同一帖', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
        registerImageSubmit(state, when);
        registerImageSubmit(state, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
        then('第二次返回的 _id 应与第一次相同', () => {
            expect(state.results).toHaveLength(2);
            expect(state.results[1]._id).toBe(state.results[0]._id);
        });
    });
});

afterEach(() => {
    __setDBForTest(null);
    __setUIDProviderForTest(null);
    jest.restoreAllMocks();
});
