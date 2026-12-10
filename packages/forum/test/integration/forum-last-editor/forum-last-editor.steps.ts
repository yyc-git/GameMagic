// test-change: F10 测试类型收窄：fake store/inc 改用 FakeStore 具体类型，未改既有断言
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for last editor marker.
 *
 * Mocks CloudBase db layer and directly calls updatePost to verify that:
 * - Editing a post by a non-author records lastEditedBy=editor
 * - Editing a post by the author also records lastEditedBy=author
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { FakeStore } from '../../helpers/fakeStore';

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
    };
}

function makeQuery(name: string, filters: Array<Record<string, unknown>>) {
    return {
        get: () => {
            let results = [...(stores[name] || [])];
            for (const filter of filters) {
                results = results.filter((item: any) => matchesFilter(item, filter));
            }
            return Promise.resolve({ data: results });
        },
        limit: () => ({
            get: () => {
                let results = [...(stores[name] || [])];
                return Promise.resolve({ data: results });
            },
        }),
        orderBy: () => ({
            get: () => Promise.resolve({ data: [...(stores[name] || [])] }),
            limit: () => ({
                get: () => Promise.resolve({ data: [...(stores[name] || [])] }),
            }),
        }),
    };
}

function matchesFilter(item: any, filter: Record<string, unknown>): boolean {
    for (const [key, val] of Object.entries(filter)) {
        if (item[key] !== val) return false;
    }
    return true;
}

const mockDB = {
    command: {
        inc: (n: number) => ({ __inc: n }),
        remove: () => ({ __remove: true } as const),
        eq: (val: any) => val,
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

import {
    updatePost,
} from '../../../src/api/forumService';

// ============================================================
// Test helpers
// ============================================================

function resetStores(): void {
    Object.keys(stores).forEach(k => delete stores[k]);
    idCounter = 1;
}

function addPost(postId: string, authorName: string): void {
    const posts = (stores[COL.forum_posts] = stores[COL.forum_posts] || []);
    const post = {
        _id: postId,
        title: 'Test Post',
        content: 'Test content',
        authorName,
        tagName: 'bug',
        likeCount: 0,
        commentCount: 0,
        viewCount: 0,
        isPinned: false,
        isEssence: false,
        bugStatus: null,
        imageIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lastReplyAt: Date.now(),
    };
    const existing = posts.findIndex((p: any) => p._id === postId);
    if (existing >= 0) {
        posts[existing] = { ...posts[existing], ...post };
    } else {
        posts.push(post);
    }
}

// ============================================================
// Feature definition
// ============================================================

const feature = loadFeature('test/integration/forum-last-editor/forum-last-editor.feature');

defineFeature(feature, (test) => {
    beforeEach(() => {
        resetStores();
    });

    const givenPost = (given: any) => {
        given(/^a post "([^"]+)" exists with authorName "([^"]+)"$/, (postId: string, authorName: string) => {
            addPost(postId, authorName);
        });
    };

    const whenEditPost = (when: any) => {
        when(/^user "([^"]+)" edits post "([^"]+)"$/, async (editor: string, postId: string) => {
            await updatePost(postId, { title: 'Edited title' }, editor);
        });
    };

    test('Non-author edits a post and lastEditedBy is recorded', ({ given, when, then }) => {
        givenPost(given);
        whenEditPost(when);
        then(/^gm_forum_posts collection has a post with _id "([^"]+)" and lastEditedBy "([^"]+)"$/, (postId: string, expectedEditor: string) => {
            const posts = stores[COL.forum_posts] || [];
            const post = posts.find((p: any) => p._id === postId);
            expect(post).toBeDefined();
            expect(post.lastEditedBy).toBe(expectedEditor);
        });
    });

    test('Author edits their own post and lastEditedBy records the author', ({ given, when, then }) => {
        givenPost(given);
        whenEditPost(when);
        then(/^gm_forum_posts collection has a post with _id "([^"]+)" and lastEditedBy "([^"]+)"$/, (postId: string, expectedEditor: string) => {
            const posts = stores[COL.forum_posts] || [];
            const post = posts.find((p: any) => p._id === postId);
            expect(post).toBeDefined();
            expect(post.lastEditedBy).toBe(expectedEditor);
        });
    });
});
