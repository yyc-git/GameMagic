// test-change: F10 测试类型收窄：fake store/dataTable 改用 FakeStore/DataTableRow，未改既有断言
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for bug status management.
 *
 * Mocks CloudBase db layer and directly calls setBugStatus to verify
 * that:
 * - Admin/moderator can toggle bug status on another user's post
 * - Author can toggle their own bug status
 * - Notifications are sent correctly (skip self-op)
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { FakeStore, DataTableRow } from '../../helpers/fakeStore';

// ============================================================
// CloudBase DB Mock — in-memory stores simulating TDS behavior
// ============================================================

const stores: FakeStore = {};
let idCounter = 1;

interface StoreItem {
    _id: string;
    [key: string]: any;
}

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
    getPostById,
} from '../../../src/api/forumService';

// ============================================================
// Test helpers
// ============================================================

function resetStores(): void {
    Object.keys(stores).forEach(k => delete stores[k]);
    idCounter = 1;
}

function addForumUser(username: string, role: string = 'user'): void {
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

function addBugPost(postId: string, authorName: string, bugStatus: string, title?: string): void {
    const posts = (stores[COL.forum_posts] = stores[COL.forum_posts] || []);
    const post = {
        _id: postId,
        title: title || `Bug Post ${postId}`,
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

const feature = loadFeature('test/integration/forum-bug-status/forum-bug-status.feature');

defineFeature(feature, (test) => {
    beforeEach(() => {
        resetStores();
    });

    // ============================
    // Helper: background "logged in"
    // ============================

    const givenLoggedIn = (given: any) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
    };

    // ============================
    // Scenario 1: Admin toggles another user's bug post from open → closed
    // ============================

    test('Admin toggles another user\'s bug post status from open to closed', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^admin user "([^"]+)" exists$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^user "([^"]+)" is not an admin$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^bug post "([^"]+)" exists, author is "([^"]+)", with bugStatus "([^"]+)"$/, (postId: string, author: string, bugStatus: string) => {
            addBugPost(postId, author, bugStatus);
        });

        when(/^user "([^"]+)" toggles bug status on post "([^"]+)" to "([^"]+)"$/, async (operator: string, postId: string, newStatus: string) => {
            await setBugStatus(postId, newStatus as any, operator);
        });

        then(/^gm_forum_posts collection has a post with _id "([^"]+)" and bugStatus "([^"]+)"$/, async (postId: string, expectedStatus: string) => {
            const posts = stores[COL.forum_posts] || [];
            const post = posts.find((p: any) => p._id === postId);
            expect(post).toBeDefined();
            expect(post.bugStatus).toBe(expectedStatus);
        });

        and(/^gm_forum_notifications collection exists a notification:$/, (dataTable: DataTableRow[]) => {
            const expected: Record<string, string> = {};
            for (const row of dataTable) {
                const keys = Object.keys(row);
                expected[keys[0] as string] = keys[1] as string;
                expected[row[keys[0]] as string] = row[keys[1]] as string;
            }
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === expected.type &&
                n.targetUsername === expected.targetUsername &&
                n.sourceUsername === expected.sourceUsername &&
                (expected.postId === undefined || n.postId === expected.postId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Scenario 2: Admin toggles another user's bug post from closed → open
    // ============================

    test('Admin toggles another user\'s bug post status from closed to open', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^admin user "([^"]+)" exists$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^user "([^"]+)" is not an admin$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^bug post "([^"]+)" exists, author is "([^"]+)", with bugStatus "([^"]+)"$/, (postId: string, author: string, bugStatus: string) => {
            addBugPost(postId, author, bugStatus);
        });

        when(/^user "([^"]+)" toggles bug status on post "([^"]+)" to "([^"]+)"$/, async (operator: string, postId: string, newStatus: string) => {
            await setBugStatus(postId, newStatus as any, operator);
        });

        then(/^gm_forum_posts collection has a post with _id "([^"]+)" and bugStatus "([^"]+)"$/, async (postId: string, expectedStatus: string) => {
            const posts = stores[COL.forum_posts] || [];
            const post = posts.find((p: any) => p._id === postId);
            expect(post).toBeDefined();
            expect(post.bugStatus).toBe(expectedStatus);
        });

        and(/^gm_forum_notifications collection exists a notification:$/, (dataTable: DataTableRow[]) => {
            const expected: Record<string, string> = {};
            for (const row of dataTable) {
                const keys = Object.keys(row);
                expected[keys[0] as string] = keys[1] as string;
                expected[row[keys[0]] as string] = row[keys[1]] as string;
            }
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === expected.type &&
                n.targetUsername === expected.targetUsername &&
                n.sourceUsername === expected.sourceUsername &&
                (expected.postId === undefined || n.postId === expected.postId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Scenario 3: Author toggles their own bug post — no self-notification
    // ============================

    test('Author toggles their own bug post status - no self-notification', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^user "([^"]+)" is not an admin$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^bug post "([^"]+)" exists, author is "([^"]+)", with bugStatus "([^"]+)"$/, (postId: string, author: string, bugStatus: string) => {
            addBugPost(postId, author, bugStatus);
        });

        when(/^user "([^"]+)" toggles bug status on post "([^"]+)" to "([^"]+)"$/, async (operator: string, postId: string, newStatus: string) => {
            await setBugStatus(postId, newStatus as any, operator);
        });

        then(/^gm_forum_posts collection has a post with _id "([^"]+)" and bugStatus "([^"]+)"$/, async (postId: string, expectedStatus: string) => {
            const posts = stores[COL.forum_posts] || [];
            const post = posts.find((p: any) => p._id === postId);
            expect(post).toBeDefined();
            expect(post.bugStatus).toBe(expectedStatus);
        });

        and(/^gm_forum_notifications collection has no notification with type "([^"]+)" and sourceUsername "([^"]+)"$/, (type: string, sourceUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.sourceUsername === sourceUsername,
            );
            expect(found).toBeUndefined();
        });
    });
});
