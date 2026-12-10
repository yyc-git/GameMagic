// test-change: F10 测试类型收窄：results 改 CreatedDoc[]、in 改 unknown[]，未改既有断言
// 集成测试：真实调用 createPost / updatePost / createComment，仅注入内存假 DB 与 UID。
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { CreatedDoc } from '../helpers/fakeStore';

import { createPost, updatePost, createComment, getPostById } from '../../src/api/forumService';
import { __setDBForTest, __setUIDProviderForTest, ensureDB } from '../../src/api/cloudbase';
import { COLLECTION_NAMES } from '../../src/types';

const feature = loadFeature('test/unit/forum-post-write-guard.feature');

interface GuardState {
    baseMs: number;
    nowMs: number;
    collections: Map<string, Map<string, any>>;
    counter: number;
    results: CreatedDoc[];
    lastError: any;
}

function createForumDb(state: GuardState) {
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
                        skip(n: number) { offset = n; return builder; },
                        limit(n: number) { pageSize = n; return builder; },
                        field() { return builder; },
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

function formState(): GuardState {
    return { baseMs: 0, nowMs: 0, collections: new Map(), counter: 0, results: [], lastError: null };
}

const postStore = (state: GuardState) => state.collections.get(COLLECTION_NAMES.forum_posts) as Map<string, any>;
const commentStore = (state: GuardState) => state.collections.get(COLLECTION_NAMES.forum_comments) as Map<string, any>;

defineFeature(feature, (test) => {
    const setup = (state: GuardState, given: any) => {
        const db = createForumDb(state);
        given(/^帖子标签 "(.*)" 可用$/, async (tagName: string) => {
            __setDBForTest(db);
            __setUIDProviderForTest(() => Promise.resolve('uid_alice'));
            jest.spyOn(Date, 'now').mockImplementation(() => state.nowMs);
            jest.spyOn(console, 'log').mockImplementation(() => undefined);
            jest.spyOn(console, 'warn').mockImplementation(() => undefined);
            jest.spyOn(console, 'error').mockImplementation(() => undefined);
            const resolved = await ensureDB();
            if (resolved !== db) throw new Error('__setDBForTest 注入未生效，拒绝写库');
            db.collection(COLLECTION_NAMES.forum_tags).doc('tag_bug').set({ _id: 'tag_bug', name: tagName });
            db.collection(COLLECTION_NAMES.forum_posts);
            db.collection(COLLECTION_NAMES.forum_comments);
        });
    };

    const registerTime = (state: GuardState, given: any) => {
        given(/^当前用户 "(.*)"$/, () => undefined);
        given(/^当前时间为 "(.*)"$/, (iso: string) => {
            state.baseMs = Date.parse(iso);
            state.nowMs = state.baseMs;
        });
    };

    const submitAt = async (state: GuardState, minutes: string, title: string, content: string) => {
        state.nowMs = state.baseMs + Number(minutes) * 60 * 1000;
        state.lastError = null;
        try {
            state.results.push(await createPost({ title, content, tagId: 'tag_bug' }, 'alice'));
        } catch (error) {
            state.lastError = error;
        }
    };

    const registerSubmitAt = (state: GuardState, register: any, keyword: any) => {
        keyword(/^用户 "(.*)" 在 (\d+) 分钟提交标题 "(.*)" 正文 "(.*)"$/, (user: string, minutes: string, title: string, content: string) =>
            submitAt(state, minutes, title, content));
    };

    const registerSubmitAgain = (state: GuardState, register: any) => {
        register(/^用户 "(.*)" 在 (\d+) 分钟再次提交标题 "(.*)" 正文 "(.*)"$/, (user: string, minutes: string, title: string, content: string) =>
            submitAt(state, minutes, title, content));
    };

    test('发帖使用不存在的 tagId 时拒绝写入', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        registerTime(state, given);
        when(/^用户 "(.*)" 使用不存在的标签 "(.*)" 提交标题 "(.*)" 正文 "(.*)"$/, async (user: string, tagId: string, title: string, content: string) => {
            state.nowMs = state.baseMs;
            state.lastError = null;
            try {
                state.results.push(await createPost({ title, content, tagId }, user));
            } catch (error) {
                state.lastError = error;
            }
        });
        then(/^发帖应抛出错误且消息包含 "(.*)"$/, (fragment: string) => {
            expect(state.lastError).toBeInstanceOf(Error);
            expect(String(state.lastError.message)).toContain(fragment);
        });
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
    });

    test('编辑改成不存在的 tagId 时拒绝写入', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        registerTime(state, given);
        given(/^库中已有一条作者 "(.*)" 标签 "(.*)" 的帖子$/, (author: string, tagName: string) => {
            postStore(state).set('seed_post_1', {
                _id: 'seed_post_1', title: '原始帖', content: '原始正文', authorName: author,
                tagId: 'tag_bug', tagName, createdAt: state.nowMs, updatedAt: state.nowMs,
            });
        });
        when(/^编辑该帖改成不存在的标签 "(.*)"$/, async (tagId: string) => {
            state.lastError = null;
            try {
                await updatePost('seed_post_1', { tagId }, 'alice');
            } catch (error) {
                state.lastError = error;
            }
        });
        then(/^编辑应抛出错误且消息包含 "(.*)"$/, (fragment: string) => {
            expect(state.lastError).toBeInstanceOf(Error);
            expect(String(state.lastError.message)).toContain(fragment);
        });
        then(/^该帖的 tagName 仍为 "(.*)"$/, async (tagName: string) => {
            const post = await getPostById('seed_post_1');
            expect(post?.tagName).toBe(tagName);
        });
    });

    test('10 分钟内第 3 个帖子被拒', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        registerTime(state, given);
        registerSubmitAt(state, when, when);
        registerSubmitAt(state, when, when);
        registerSubmitAt(state, when, when);
        then('第 3 次发帖应被限流拒绝', () => {
            expect(state.lastError).toBeInstanceOf(Error);
            expect(String(state.lastError.message)).toContain('最多 2');
        });
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
    });

    test('超过 10 分钟后允许发第 3 个帖子', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        registerTime(state, given);
        registerSubmitAt(state, when, when);
        registerSubmitAt(state, when, when);
        registerSubmitAt(state, when, when);
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(state.lastError).toBeNull();
            expect(postStore(state).size).toBe(Number(count));
        });
    });

    test('10 分钟内第 6 条评论被拒', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        registerTime(state, given);
        given(/^库中已有一条作者 "(.*)" 标签 "(.*)" 的帖子$/, (author: string, tagName: string) => {
            postStore(state).set('seed_post_1', {
                _id: 'seed_post_1', title: '原始帖', content: '原始正文', authorName: author,
                tagId: 'tag_bug', tagName, createdAt: state.nowMs, updatedAt: state.nowMs, commentCount: 0,
            });
        });
        given(/^用户 "(.*)" 已在该帖下 (\d+) 条评论$/, (author: string, count: string) => {
            for (let i = 0; i < Number(count); i += 1) {
                state.counter += 1;
                commentStore(state).set('seed_c_' + state.counter, {
                    _id: 'seed_c_' + state.counter, postId: 'seed_post_1', authorName: author,
                    content: 'seed ' + state.counter, createdAt: state.baseMs + (i + 1) * 1000,
                });
            }
        });
        when(/^用户 "(.*)" 在该帖下发第 (\d+) 条评论 "(.*)"$/, async (author: string, ordinal: string, content: string) => {
            state.nowMs = state.baseMs + 2 * 60 * 1000;
            state.lastError = null;
            try {
                state.results.push(await createComment({ postId: 'seed_post_1', content }, author));
            } catch (error) {
                state.lastError = error;
            }
        });
        then('评论应被限流拒绝', () => {
            expect(state.lastError).toBeInstanceOf(Error);
            expect(String(state.lastError.message)).toContain('最多 5');
        });
        then(/^数据库中应有 (\d+) 条评论$/, (count: string) => {
            expect(commentStore(state).size).toBe(Number(count));
        });
    });

    test('幂等命中的重复提交不占配额', ({ given, when, then }) => {
        const state = formState();
        setup(state, given);
        registerTime(state, given);
        registerSubmitAt(state, when, when);
        registerSubmitAt(state, when, when);
        registerSubmitAgain(state, when);
        then('该重复提交返回与第一次相同的 _id', () => {
            expect(state.lastError).toBeNull();
            expect(state.results).toHaveLength(3);
            expect(state.results[2]._id).toBe(state.results[0]._id);
        });
        then(/^数据库中应有 (\d+) 条帖子$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
        when(/^用户 "(.*)" 在 (\d+) 分钟提交标题 "(.*)" 正文 "(.*)"$/, (user: string, minutes: string, title: string, content: string) =>
            submitAt(state, minutes, title, content));
        then('第 4 次提交应被限流拒绝', () => {
            expect(state.lastError).toBeInstanceOf(Error);
            expect(String(state.lastError.message)).toContain('最多 2');
        });
        then(/^库中帖子总数仍为 (\d+) 条$/, (count: string) => {
            expect(postStore(state).size).toBe(Number(count));
        });
    });
});

afterEach(() => {
    __setDBForTest(null);
    __setUIDProviderForTest(null);
    jest.restoreAllMocks();
});
