// test-change: F10 测试类型收窄：FakeStore/QueryOperator/unknown[] 并去掉 as any，未改既有断言
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for post read status.
 *
 * Mocks CloudBase db layer and directly calls createPost / markAsReadByAdmin
 * to verify that:
 * - Player bug/suggestion posts are created with readByAdmin=false
 * - Player discussion posts are created without a readByAdmin field
 * - Admin-authored bug posts are created without a readByAdmin field
 * - markAsReadByAdmin flips readByAdmin to true
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { FakeStore, QueryOperator } from '../../helpers/fakeStore';

// ============================================================
// CloudBase DB Mock — in-memory stores simulating TDS behavior
// ============================================================

const stores: FakeStore = {};
let idCounter = 1;

function isInc(val: unknown): val is { __inc: number } {
    return typeof val === 'object' && val !== null && '__inc' in (val as Record<string, unknown>);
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
                    } else {
                        col[idx][key] = val;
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
    createPost,
    markAsReadByAdmin,
} from '../../../src/api/forumService';

// ============================================================
// Test helpers
// ============================================================

function resetStores(): void {
    Object.keys(stores).forEach(k => delete stores[k]);
    idCounter = 1;
}

function addTag(tagId: string, name: string): void {
    (stores[COL.forum_tags] = stores[COL.forum_tags] || []).push({
        _id: tagId,
        name,
        color: '#ffffff',
        description: '',
        sortOrder: 0,
        postCount: 0,
    });
}

function addUser(username: string, role: string): void {
    (stores[COL.forum_users] = stores[COL.forum_users] || []).push({
        _id: `user_${username}`,
        username,
        displayName: username,
        role,
        postCount: 0,
        commentCount: 0,
        createdAt: Date.now(),
    });
}

function addPost(postId: string, authorName: string, readByAdmin?: boolean): void {
    const posts = (stores[COL.forum_posts] = stores[COL.forum_posts] || []);
    const post: any = {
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
    if (readByAdmin !== undefined) post.readByAdmin = readByAdmin;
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

const feature = loadFeature('test/integration/forum-post-read-status/forum-post-read-status.feature');

let lastCreatedPost: any = null;

defineFeature(feature, (test) => {
    beforeEach(() => {
        resetStores();
        lastCreatedPost = null;
    });

    const givenTag = (given: any) => {
        given(/^tag "([^"]+)" exists with name "([^"]+)"$/, (tagId: string, name: string) => {
            addTag(tagId, name);
        });
    };

    const andUser = (and: any) => {
        and(/^user "([^"]+)" exists with role "([^"]+)"$/, (username: string, role: string) => {
            addUser(username, role);
        });
    };

    const whenCreatePost = (when: any) => {
        when(/^user "([^"]+)" creates a post with tagId "([^"]+)"$/, async (username: string, tagId: string) => {
            lastCreatedPost = await createPost({ title: 'Test Post', content: 'Test content', tagId }, username);
        });
    };

    test('Player creates a bug post marked as unread by admin', ({ given, and, when, then }) => {
        givenTag(given);
        andUser(and);
        whenCreatePost(when);
        then(/^the created post has readByAdmin false$/, () => {
            expect(lastCreatedPost).toBeDefined();
            expect(lastCreatedPost.readByAdmin).toBe(false);
        });
    });

    test('Player creates a suggestion post marked as unread by admin', ({ given, and, when, then }) => {
        givenTag(given);
        andUser(and);
        whenCreatePost(when);
        then(/^the created post has readByAdmin false$/, () => {
            expect(lastCreatedPost).toBeDefined();
            expect(lastCreatedPost.readByAdmin).toBe(false);
        });
    });

    test('Player creates a discussion post without read status', ({ given, and, when, then }) => {
        givenTag(given);
        andUser(and);
        whenCreatePost(when);
        then(/^the created post has no readByAdmin field$/, () => {
            expect(lastCreatedPost).toBeDefined();
            expect(lastCreatedPost.readByAdmin).toBeUndefined();
        });
    });

    test('Admin creates a bug post without read status', ({ given, and, when, then }) => {
        givenTag(given);
        andUser(and);
        whenCreatePost(when);
        then(/^the created post has no readByAdmin field$/, () => {
            expect(lastCreatedPost).toBeDefined();
            expect(lastCreatedPost.readByAdmin).toBeUndefined();
        });
    });

    test('Admin reads a player post and it becomes read', ({ given, when, then }) => {
        given(/^a post "([^"]+)" exists with authorName "([^"]+)" and readByAdmin false$/, (postId: string, authorName: string) => {
            addPost(postId, authorName, false);
        });
        when(/^user "([^"]+)" marks post "([^"]+)" as read by admin$/, async (username: string, postId: string) => {
            await markAsReadByAdmin(postId, username);
        });
        then(/^gm_forum_posts collection has a post with _id "([^"]+)" and readByAdmin true$/, (postId: string) => {
            const posts = stores[COL.forum_posts] || [];
            const post = posts.find((p: any) => p._id === postId);
            expect(post).toBeDefined();
            expect(post.readByAdmin).toBe(true);
        });
    });
});
