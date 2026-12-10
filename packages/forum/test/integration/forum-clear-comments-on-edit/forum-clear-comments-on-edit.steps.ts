// test-change: F10 测试类型收窄：stores/操作符/数组参数改用 FakeStore/QueryOperator/unknown[]，未改既有断言
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for the "clear comments on edit" post switch.
 *
 * Mocks only the CloudBase db layer, then calls the real forumService
 * functions (createPost / createComment / updatePost) to verify:
 * - A post created with clearCommentsOnEdit=true purges its comments on every edit.
 * - A post created with clearCommentsOnEdit=false keeps its comments on edit.
 * - Toggling the flag false -> true purges comments on that edit.
 * - Toggling the flag true -> false keeps comments on that edit.
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { FakeStore, QueryOperator } from '../../helpers/fakeStore';

// ============================================================
// CloudBase DB Mock — in-memory stores simulating TDS behavior
// ============================================================

const stores: FakeStore = {};
let idCounter = 1;

function isInc(val: unknown): val is { __inc: number } {
    return typeof val === 'object' && val !== null && '__inc' in (val as any);
}

function isRemove(val: unknown): val is { __remove: true } {
    return typeof val === 'object' && val !== null && '__remove' in (val as any);
}

function matchesFilter(item: any, filter: Record<string, unknown>): boolean {
    for (const [key, val] of Object.entries(filter)) {
        if (typeof val === 'object' && val !== null) {
            const op = val as QueryOperator;
            if ('__neq' in op) { if (item[key] === op.__neq) return false; }
            else if ('__gt' in op) { if (!(item[key] > op.__gt)) return false; }
            else if ('__gte' in op) { if (!(item[key] >= op.__gte)) return false; }
            else if ('__lt' in op) { if (!(item[key] < op.__lt)) return false; }
            else if ('__lte' in op) { if (!(item[key] <= op.__lte)) return false; }
            else if ('__in' in op) { if (!op.__in.includes(item[key])) return false; }
            else if ('__nin' in op) { if (op.__nin.includes(item[key])) return false; }
            else if ('__eq' in op) { if (item[key] !== op.__eq) return false; }
            else if (item[key] !== val) return false;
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
                        col[idx][key] = Number(col[idx][key] ?? 0) + val.__inc;
                    } else if (isRemove(val)) {
                        delete col[idx][key];
                    } else {
                        (col[idx] as any)[key] = val;
                    }
                }
            }
            return Promise.resolve({ updated: 1 });
        },
        set: (data: Record<string, unknown>) => {
            const col = stores[collectionName] || [];
            const idx = col.findIndex((d: any) => d._id === docId);
            if (idx !== -1) {
                col[idx] = { ...col[idx], ...data, _id: docId };
            } else {
                col.push({ ...data, _id: docId });
            }
            return Promise.resolve({ updated: 1 });
        },
        remove: () => {
            const col = stores[collectionName] || [];
            const idx = col.findIndex((d: any) => d._id === docId);
            if (idx !== -1) col.splice(idx, 1);
            return Promise.resolve({ removed: 1 });
        },
    };
}

function makeQuery(name: string, filters: Array<Record<string, unknown>>) {
    const run = () => {
        let results = [...(stores[name] || [])];
        for (const filter of filters) {
            results = results.filter((item: any) => matchesFilter(item, filter));
        }
        return results;
    };
    const query: any = {
        where: (filter: Record<string, unknown>) => makeQuery(name, [...filters, filter]),
        get: () => Promise.resolve({ data: run() }),
        count: () => Promise.resolve({ total: run().length }),
        limit: () => ({ get: () => Promise.resolve({ data: run() }) }),
        orderBy: () => query,
        skip: () => query,
    };
    return query;
}

const mockDB = {
    command: {
        inc: (n: number) => ({ __inc: n }),
        remove: () => ({ __remove: true } as const),
        eq: (val: any) => ({ __eq: val }),
        neq: (val: any) => ({ __neq: val }),
        gt: (val: any) => ({ __gt: val }),
        gte: (val: any) => ({ __gte: val }),
        lt: (val: any) => ({ __lt: val }),
        lte: (val: any) => ({ __lte: val }),
        in: (vals: unknown[]) => ({ __in: vals }),
        nin: (vals: unknown[]) => ({ __nin: vals }),
        and: (...args: unknown[]) => args,
        or: (...args: unknown[]) => args,
    },
    collection: (name: string) => {
        if (!stores[name]) stores[name] = [];
        const col = stores[name];
        return {
            add: (data: any) => {
                const _id = String(idCounter++);
                col.push({ ...data, _id });
                return Promise.resolve({ id: _id });
            },
            doc: (id: string) => makeDocRef(name, id),
            where: (filter: Record<string, unknown>) => makeQuery(name, [filter]),
        };
    },
};

jest.mock('../../../src/api/cloudbase', () => ({
    ensureDB: jest.fn(() => Promise.resolve(mockDB)),
    getCurrentUID: jest.fn(() => Promise.resolve('mock-uid')),
    ensureAuthenticated: jest.fn(() => Promise.resolve()),
    initCloudBase: jest.fn(() => Promise.resolve()),
    ensureCollection: jest.fn(() => Promise.resolve(true)),
}));

jest.mock('../../../src/api/translateService', () => ({
    detectLanguage: jest.fn(() => 'en'),
    translateText: jest.fn((text: string) => Promise.resolve(text)),
}));

import {
    createPost,
    createComment,
    updatePost,
} from '../../../src/api/forumService';

// ============================================================
// Test helpers
// ============================================================

let postIds: Record<string, string> = {};

function resetStores(): void {
    Object.keys(stores).forEach(k => delete stores[k]);
    idCounter = 1;
    postIds = {};
    // seed a tag so createPost resolves the tag name normally
    stores[COL.forum_tags] = [{
        _id: 'tag1',
        name: '讨论',
        color: '#61afef',
        description: 'discussion',
        sortOrder: 2,
        postCount: 0,
    }];
}

function commentCountFor(postId: string): number {
    return (stores[COL.forum_comments] || []).filter((c: any) => c.postId === postId).length;
}

// ============================================================
// Feature definition
// ============================================================

const feature = loadFeature('test/integration/forum-clear-comments-on-edit/forum-clear-comments-on-edit.feature');

defineFeature(feature, (test) => {
    beforeEach(() => {
        resetStores();
    });

    const givenPostWithFlag = (given: any, flag: boolean) => {
        given(new RegExp(`^post "([^"]+)" is created by "([^"]+)" with clearCommentsOnEdit ${flag}$`), async (name: string, author: string) => {
            const post = await createPost({
                title: `Post ${name}`,
                content: 'Post content',
                tagId: 'tag1',
                clearCommentsOnEdit: flag,
            }, author);
            postIds[name] = post._id!;
        });
    };

    const andCommentAdded = (and: any) => {
        and(/^a comment is added to post "([^"]+)" by "([^"]+)"$/, async (name: string, author: string) => {
            await createComment({ postId: postIds[name], content: 'A comment' }, author);
        });
    };

    const whenEditWithoutToggle = (when: any) => {
        when(/^user "([^"]+)" edits post "([^"]+)" without changing clearCommentsOnEdit$/, async (editor: string, name: string) => {
            await updatePost(postIds[name], { title: 'Edited title' }, editor);
        });
    };

    const whenEditWithToggle = (when: any, flag: boolean) => {
        when(new RegExp(`^user "([^"]+)" edits post "([^"]+)" and sets clearCommentsOnEdit to ${flag}$`), async (editor: string, name: string) => {
            await updatePost(postIds[name], { title: 'Edited title', clearCommentsOnEdit: flag }, editor);
        });
    };

    const thenCommentCount = (then: any) => {
        then(/^gm_forum_comments collection has (\d+) comments? for post "([^"]+)"$/, (count: string, name: string) => {
            expect(commentCountFor(postIds[name])).toBe(parseInt(count, 10));
        });
    };

    test('Post created with clearCommentsOnEdit true deletes comments on edit', ({ given, and, when, then }) => {
        givenPostWithFlag(given, true);
        andCommentAdded(and);
        whenEditWithoutToggle(when);
        thenCommentCount(then);
    });

    test('Post created with clearCommentsOnEdit false keeps comments on edit', ({ given, and, when, then }) => {
        givenPostWithFlag(given, false);
        andCommentAdded(and);
        whenEditWithoutToggle(when);
        thenCommentCount(then);
    });

    test('Toggling clearCommentsOnEdit from false to true deletes comments on edit', ({ given, and, when, then }) => {
        givenPostWithFlag(given, false);
        andCommentAdded(and);
        whenEditWithToggle(when, true);
        thenCommentCount(then);
    });

    test('Toggling clearCommentsOnEdit from true to false keeps comments on edit', ({ given, and, when, then }) => {
        givenPostWithFlag(given, true);
        andCommentAdded(and);
        whenEditWithToggle(when, false);
        thenCommentCount(then);
    });
});
