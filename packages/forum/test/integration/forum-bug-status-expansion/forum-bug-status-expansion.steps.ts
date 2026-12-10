// test-change: F10 测试类型收窄：fake store/inc 改用 FakeStore 具体类型，未改既有断言
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for bug status expansion.
 *
 * Mocks CloudBase db layer and directly calls setBugStatus to verify that:
 * - The 4 new bug statuses (not-exist / cannot-reproduce / unclear / not-a-bug)
 *   are persisted to the post.
 * - Each new status sends the corresponding notification type to the author.
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { FakeStore, DataTableRow } from '../../helpers/fakeStore';

// ============================================================
// CloudBase DB Mock — in-memory stores simulating TDS behavior
// ============================================================

const stores: FakeStore = {};
let idCounter = 1;

function isInc(val: unknown): val is { __inc: number } {
    return typeof val === 'object' && val !== null && '__inc' in (val as any);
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
    setBugStatus,
} from '../../../src/api/forumService';

// ============================================================
// Test helpers
// ============================================================

function resetStores(): void {
    Object.keys(stores).forEach(k => delete stores[k]);
    idCounter = 1;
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

function addBugPost(postId: string, authorName: string, bugStatus: string): void {
    const posts = (stores[COL.forum_posts] = stores[COL.forum_posts] || []);
    const post = {
        _id: postId,
        title: `Bug Post ${postId}`,
        content: 'Test bug content',
        authorName,
        tagName: 'bug',
        likeCount: 0,
        commentCount: 0,
        viewCount: 0,
        isPinned: false,
        isEssence: false,
        bugStatus,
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

const feature = loadFeature('test/integration/forum-bug-status-expansion/forum-bug-status-expansion.feature');

defineFeature(feature, (test) => {
    beforeEach(() => {
        resetStores();
    });

    const givenUser = (given: any) => {
        given(/^user "([^"]+)" exists with role "([^"]+)"$/, (username: string, role: string) => {
            addUser(username, role);
        });
    };

    const andBugPost = (and: any) => {
        and(/^bug post "([^"]+)" exists, author is "([^"]+)", with bugStatus "([^"]+)"$/, (postId: string, author: string, bugStatus: string) => {
            addBugPost(postId, author, bugStatus);
        });
    };

    const whenSetBugStatus = (when: any) => {
        when(/^user "([^"]+)" sets bug status on post "([^"]+)" to "([^"]+)"$/, async (operator: string, postId: string, newStatus: string) => {
            await setBugStatus(postId, newStatus as any, operator);
        });
    };

    const thenBugStatus = (then: any) => {
        then(/^gm_forum_posts collection has a post with _id "([^"]+)" and bugStatus "([^"]+)"$/, (postId: string, expectedStatus: string) => {
            const posts = stores[COL.forum_posts] || [];
            const post = posts.find((p: any) => p._id === postId);
            expect(post).toBeDefined();
            expect(post.bugStatus).toBe(expectedStatus);
        });
    };

    const andNotification = (and: any) => {
        and(/^gm_forum_notifications collection has a notification with type "([^"]+)" and targetUsername "([^"]+)"$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) => n.type === type && n.targetUsername === targetUsername);
            expect(found).toBeDefined();
        });
    };

    test('Admin sets bug status to not-exist and notifies the author', ({ given, and, when, then }) => {
        givenUser(given);
        andBugPost(and);
        whenSetBugStatus(when);
        thenBugStatus(then);
        andNotification(and);
    });

    test('Admin sets bug status to cannot-reproduce and notifies the author', ({ given, and, when, then }) => {
        givenUser(given);
        andBugPost(and);
        whenSetBugStatus(when);
        thenBugStatus(then);
        andNotification(and);
    });

    test('Admin sets bug status to unclear and notifies the author', ({ given, and, when, then }) => {
        givenUser(given);
        andBugPost(and);
        whenSetBugStatus(when);
        thenBugStatus(then);
        andNotification(and);
    });

    test('Admin sets bug status to not-a-bug and notifies the author', ({ given, and, when, then }) => {
        givenUser(given);
        andBugPost(and);
        whenSetBugStatus(when);
        thenBugStatus(then);
        andNotification(and);
    });
});
