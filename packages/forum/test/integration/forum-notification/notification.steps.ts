// test-change: 新增「云函数不可用逐条降级仍标已读」回归场景，并做 F10 类型收窄（FakeStore/DataTableRow），既有断言未动
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for forum notification system.
 *
 * Mocks CloudBase db layer and directly calls notification CRUD functions
 * and existing handlers (createPost, createComment, likePost) to verify
 * that notifications are created correctly as side-effects.
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { FakeStore, FakeDoc, QueryOperator, DataTableRow } from '../../helpers/fakeStore';

// ============================================================
// CloudBase DB Mock — in-memory stores simulating TDS behavior
// ============================================================

const stores: FakeStore = {};
// Ephemeral values carried between steps that are not collection rows.
const scratch: Record<string, unknown> = {};
const scratchDocs: Record<string, FakeDoc[]> = {};
let idCounter = 1;

function isInc(val: unknown): val is { __inc: number } {
    return typeof val === 'object' && val !== null && '__inc' in (val as Record<string, unknown>);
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

function makeQuery(collectionName: string, filters: Record<string, unknown>[]) {
    let _orderField: string | undefined;
    let _orderDir: 'asc' | 'desc' = 'desc';
    let _skip = 0;
    let _limitVal: number | undefined;

    const self: any = {
        orderBy: (field: string, dir: 'asc' | 'desc') => {
            _orderField = field;
            _orderDir = dir || 'desc';
            return self;
        },
        skip: (n: number) => { _skip = n; return self; },
        limit: (n: number) => { _limitVal = n; return self; },
        get: () => {
            let items = [...(stores[collectionName] || [])];
            for (const f of filters) items = items.filter(item => matchesFilter(item, f));
            // sort
            if (_orderField) {
                items.sort((a, b) => {
                    const aVal = (a[_orderField!] ?? 0) as number;
                    const bVal = (b[_orderField!] ?? 0) as number;
                    return _orderDir === 'asc' ? aVal - bVal : bVal - aVal;
                });
            }
            items = items.slice(_skip, _skip + (_limitVal ?? items.length));
            return Promise.resolve({ data: items });
        },
        count: () => {
            let items = [...(stores[collectionName] || [])];
            for (const f of filters) items = items.filter(item => matchesFilter(item, f));
            return Promise.resolve({ total: items.length });
        },
    };
    return self;
}

function makeBatch(db: any) {
    const ops: Array<() => Promise<void>> = [];
    return {
        update: (ref: any, data: Record<string, unknown>) => {
            ops.push(() => ref.update(data));
        },
        commit: async () => {
            for (const op of ops) await op();
        },
    };
}

const mockDB = {
    command: {
        inc: (n: number) => ({ __inc: n }),
        remove: () => ({ __remove: true } as const),
        eq: (val: unknown) => ({ __eq: val }),
        neq: (val: unknown) => ({ __neq: val }),
        gt: (val: unknown) => ({ __gt: val }),
        gte: (val: unknown) => ({ __gte: val }),
        lt: (val: unknown) => ({ __lt: val }),
        lte: (val: unknown) => ({ __lte: val }),
        in: (vals: unknown[]) => ({ __in: vals }),
        nin: (vals: unknown[]) => ({ __nin: vals }),
    },
    createBatch: () => makeBatch(mockDB),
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

const CURRENT_USER = { uid: 'mock-uid' };

const mockCallFunction = jest.fn();

jest.mock('../../../src/api/cloudbase', () => ({
    ensureDB: jest.fn(() => Promise.resolve(mockDB)),
    getCurrentUID: jest.fn(() => Promise.resolve('mock-uid')),
    ensureAuthenticated: jest.fn(() => Promise.resolve()),
    initCloudBase: jest.fn(() => Promise.resolve()),
    ensureCollection: jest.fn(() => Promise.resolve(true)),
    getApp: jest.fn(() => ({ callFunction: mockCallFunction })),
}));

import {
    createPost,
    createComment,
    likePost,
    createNotification,
    getNotifications,
    getUnreadCount,
    markAsRead,
    markAsReadByPost,
    markAllAsRead,
    deleteNotification,
    deleteComment,
    getPostById,
    getForumUser,
    updatePost,
    deletePost,
    subscribeToPost,
} from '../../../src/api/forumService';
import type { CreatePostRequest, CreateCommentRequest, UpdatePostRequest } from '../../../src/types';

// ============================================================
// Test helpers
// ============================================================

function resetStores(): void {
    Object.keys(stores).forEach(k => delete stores[k]);
    idCounter = 1;
}

function addPost(postId: string, authorName: string, title?: string): void {
    const posts = (stores[COL.forum_posts] = stores[COL.forum_posts] || []);
    const post = {
        _id: postId,
        title: title || `Test Post ${postId}`,
        content: 'Test content',
        authorName,
        tagName: '讨论',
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

function addComment(commentId: string, postId: string, authorName: string): void {
    const comments = (stores[COL.forum_comments] = stores[COL.forum_comments] || []);
    comments.push({
        _id: commentId,
        postId,
        authorName,
        content: 'Test comment',
        parentId: null,
        replyToUserId: null,
        replyToUserName: null,
        createdAt: Date.now(),
    });
}

function addCommentWithContent(commentId: string, postId: string, authorName: string, content: string): void {
    const comments = (stores[COL.forum_comments] = stores[COL.forum_comments] || []);
    comments.push({
        _id: commentId,
        postId,
        authorName,
        content,
        parentId: null,
        replyToUserId: null,
        replyToUserName: null,
        createdAt: Date.now(),
    });
}

function addLike(postId: string, username: string): void {
    (stores[COL.forum_likes] = stores[COL.forum_likes] || []).push({
        postId,
        username,
        createdAt: Date.now(),
    });
}

interface NotificationOverrides {
    _id?: string;
    type?: string;
    targetUsername?: string;
    sourceUsername?: string;
    postId?: string;
    postTitle?: string;
    commentId?: string;
    isRead?: boolean;
    createdAt?: number;
    [key: string]: unknown;
}

function addNotificationOverrides(data: NotificationOverrides): void {
    (stores[COL.forum_notifications] = stores[COL.forum_notifications] || []).push({
        _id: data._id || `notif_${idCounter++}`,
        type: data.type || 'comment_post',
        targetUsername: data.targetUsername || 'player2',
        sourceUsername: data.sourceUsername || 'player1',
        postId: data.postId || 'postX',
        postTitle: data.postTitle || 'Test Post',
        commentId: data.commentId,
        isRead: data.isRead ?? false,
        createdAt: data.createdAt || Date.now(),
    });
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

function getNotificationsForUser(username: string): FakeDoc[] {
    return (stores[COL.forum_notifications] || []).filter(
        (n: any) => n.targetUsername === username,
    );
}

function countNotificationsByType(type: string, sourceUsername?: string): number {
    return (stores[COL.forum_notifications] || []).filter((n: any) => {
        if (n.type !== type) return false;
        if (sourceUsername && n.sourceUsername !== sourceUsername) return false;
        return true;
    }).length;
}

function getNotificationById(id: string): any {
    return (stores[COL.forum_notifications] || []).find((n: any) => n._id === id);
}

function getPostCommentCount(postId: string): number {
    const post = (stores[COL.forum_posts] || []).find((p: any) => p._id === postId);
    return Number(post?.commentCount ?? 0);
}

// ============================================================
// Feature definition
// ============================================================

const feature = loadFeature('test/integration/forum-notification/notification.feature');

defineFeature(feature, (test) => {
    beforeEach(() => {
        resetStores();
        mockCallFunction.mockReset();
    });

    // ============================
    // Helper: background "logged in"
    // ============================

    const givenLoggedIn = (given: any) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
    };

    // ============================
    // Scenario 1: reply_comment — notify parent comment author
    // ============================

    test('回复评论时通知原评论作者', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        and(/^帖子 "([^"]+)" 有评论 "([^"]+)"，作者为 "([^"]+)"$/, (postId: string, commentId: string, author: string) => {
            addComment(commentId, postId, author);
        });

        when(/^用户 "([^"]+)" 回复评论 "([^"]+)" \(帖子 "([^"]+)"\)，内容为 "([^"]+)"$/, async (commenter: string, parentCommentId: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = {
                postId,
                content: _content,
                parentId: parentCommentId,
            };
            await createComment(req, commenter);
            // Drain microtasks so nested async notification creation (getCommentsByPost) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
            if (expected.commentId === '(存在)') {
                expect(found.commentId).toBeDefined();
            }
        });

        and(/^该通知的 isRead 为 false$/, () => {
            const notifs = stores[COL.forum_notifications] || [];
            const latest = notifs[notifs.length - 1];
            expect(latest.isRead).toBe(false);
        });
    });

    // ============================
    // Scenario 2: reply_comment — no self-notification
    // ============================

    test('回复自己的评论不产生通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        and(/^帖子 "([^"]+)" 有评论 "([^"]+)"，作者为 "([^"]+)"$/, (postId: string, commentId: string, author: string) => {
            addComment(commentId, postId, author);
        });

        when(/^用户 "([^"]+)" 回复评论 "([^"]+)" \(帖子 "([^"]+)"\)，内容为 "([^"]+)"$/, async (commenter: string, parentCommentId: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = {
                postId,
                content: _content,
                parentId: parentCommentId,
            };
            await createComment(req, commenter);
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 reply_comment 的记录$/, () => {
            expect(countNotificationsByType('reply_comment')).toBe(0);
        });
    });

    // ============================
    // Scenario 3: comment_post — notify post author
    // ============================

    test('评论帖子时通知帖子作者', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            // Drain microtasks so nested async notification creation (isAdminUser) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Scenario 4: comment_post — no self-notification
    // ============================

    test('评论自己的帖子不产生通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            // Drain microtasks so nested async notification creation (isAdminUser) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 comment_post 的记录$/, () => {
            expect(countNotificationsByType('comment_post')).toBe(0);
        });
    });

    // ============================
    // Scenario 5: like_post — notify post author
    // ============================

    test('点赞帖子时通知帖子作者', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author, 'Test Post for Like');
        });

        and(/^帖子 "([^"]+)" 的当前 likeCount 为 (\d+)$/, (postId: string, count: string) => {
            const posts = stores[COL.forum_posts] || [];
            const post = posts.find((p: any) => p._id === postId);
            if (post) post.likeCount = Number(count);
        });

        when(/^用户 "([^"]+)" 点赞帖子 "([^"]+)"$/, async (liker: string, postId: string) => {
            const result = await likePost(postId, liker);
            scratch['__lastLikeResult'] = result;
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^likePost 操作返回 liked 为 true$/, () => {
            const result = scratch['__lastLikeResult'] as { liked: boolean };
            expect(result).toBeDefined();
            expect(result.liked).toBe(true);
        });
    });

    // ============================
    // Scenario 6: unlike — no notification
    // ============================

    test('取消点赞不产生通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author, 'Test Post');
        });

        and(/^用户 "([^"]+)" 已点赞帖子 "([^"]+)"$/, (liker: string, postId: string) => {
            addLike(postId, liker);
        });

        when(/^用户 "([^"]+)" 取消点赞帖子 "([^"]+)"$/, async (liker: string, postId: string) => {
            // First like to create the record, then like again to toggle off
            await likePost(postId, liker);
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 like_post 且 sourceUsername 为 player1 的记录$/, () => {
            expect(countNotificationsByType('like_post', 'player1')).toBe(0);
        });
    });

    // ============================
    // Scenario 7: like self-post — no notification
    // ============================

    test('点赞自己的帖子不产生通知', ({ given, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 点赞帖子 "([^"]+)"$/, async (liker: string, postId: string) => {
            await likePost(postId, liker);
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 like_post 的记录$/, () => {
            expect(countNotificationsByType('like_post')).toBe(0);
        });
    });

    // ============================
    // Scenario 8: share_post notification
    // ============================
    // Note: No production sharePost() trigger exists. This test creates notifications
    // directly via createNotification as an integration test pattern. This is acceptable
    // for now — if a production trigger is added later, update this test accordingly.

    test('分享帖子时通知帖子作者', ({ given, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author, 'Share Test');
        });

        when(/^用户 "([^"]+)" 分享帖子 "([^"]+)"$/, async (sharer: string, postId: string) => {
            const post = await getPostById(postId);
            if (post) {
                await createNotification('share_post', post.authorName, sharer, postId, post.title);
            }
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Scenario 9: share self-post — no notification
    // ============================
    // Note: No production sharePost() trigger exists. Uses createNotification directly.
    // See Scenario 8 comment for details.

    test('分享自己的帖子不产生通知', ({ given, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 分享帖子 "([^"]+)"$/, async (sharer: string, postId: string) => {
            const post = await getPostById(postId);
            if (post) {
                await createNotification('share_post', post.authorName, sharer, postId, post.title);
            }
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 share_post 的记录$/, () => {
            expect(countNotificationsByType('share_post')).toBe(0);
        });
    });

    // ============================
    // Scenario 10: new_post (admin)
    // ============================

    test('非管理员发帖时通知管理员', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        when(/^用户 "([^"]+)" 创建帖子 "([^"]+)"，标签 "([^"]+)"$/, async (author: string, postId: string, _tag: string) => {
            // Create the tag first
            (stores[COL.forum_tags] = stores[COL.forum_tags] || []).push({
                _id: 'tag_discussion',
                name: '讨论',
                color: '#61afef',
                description: '讨论',
                sortOrder: 0,
                postCount: 0,
            });
            const req: CreatePostRequest = {
                title: `Post ${postId}`,
                content: 'Content',
                tagId: 'tag_discussion',
            };
            await createPost(req, author);
            // Drain microtasks so nested async notification creation (isAdminUser) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Scenario 11: admin creates post — no notification
    // ============================

    test('管理员自己发帖不产生 new_post 通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 是管理员$/, (username: string) => {
            addForumUser(username, 'admin');
        });

        when(/^用户 "([^"]+)" 创建帖子 "([^"]+)"，标签 "([^"]+)"$/, async (author: string, postId: string, _tag: string) => {
            (stores[COL.forum_tags] = stores[COL.forum_tags] || []).push({
                _id: 'tag_announcement',
                name: '公告',
                color: '#e06c75',
                description: '公告',
                sortOrder: 0,
                postCount: 0,
            });
            const req: CreatePostRequest = {
                title: `Post ${postId}`,
                content: 'Content',
                tagId: 'tag_announcement',
            };
            await createPost(req, author);
            // Drain microtasks so nested async notification creation (isAdminUser) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 new_post 的记录$/, () => {
            expect(countNotificationsByType('new_post')).toBe(0);
        });
    });

    // ============================
    // Scenario 12: new_comment (admin)
    // ============================

    test('非管理员评论时通知管理员', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author, 'Test Post');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            // Drain microtasks so nested async notification creation (isAdminUser) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Scenario 13: admin comments — no notification
    // ============================

    test('管理员评论不产生 new_comment 通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        and(/^用户 "([^"]+)" 是管理员$/, (username: string) => {
            addForumUser(username, 'admin');
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            // Drain microtasks so nested async notification creation (isAdminUser) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 new_comment 的记录$/, () => {
            expect(countNotificationsByType('new_comment')).toBe(0);
        });
    });

    // ============================
    // Scenario 14: paginated query
    // ============================

    test('查询通知列表（分页）', ({ given, when, then, and }) => {
        givenLoggedIn(given);

        given(/^用户 "([^"]+)" 有 (\d+) 条通知$/, (username: string, count: string) => {
            const n = Number(count);
            for (let i = 0; i < n; i++) {
                addNotificationOverrides({
                    targetUsername: username,
                    sourceUsername: `user_${i}`,
                    postId: `post_${i}`,
                    postTitle: `Post ${i}`,
                    createdAt: Date.now() - i * 1000,
                });
            }
        });

        when(/^用户 "([^"]+)" 查询通知列表，第 (\d+) 页，每页 (\d+) 条$/, async (username: string, page: string, pageSize: string) => {
            const result = await getNotifications(username, Number(page), Number(pageSize));
            // Store result in a way we can access it — use stores as scratch
            scratch['__lastQueryResult'] = result;
        });

        then(/^返回 (\d+) 条通知，总共 (\d+) 条$/, (returned: string, total: string) => {
            const result = scratch['__lastQueryResult'] as { notifications: Array<{ createdAt: number }>; total: number };
            expect(result.notifications.length).toBe(Number(returned));
            expect(result.total).toBe(Number(total));
        });

        and(/^通知按 createdAt 降序排列$/, () => {
            const result = scratch['__lastQueryResult'] as { notifications: Array<{ createdAt: number }>; total: number };
            const notifs = result.notifications;
            for (let i = 1; i < notifs.length; i++) {
                expect(notifs[i].createdAt).toBeLessThanOrEqual(notifs[i - 1].createdAt);
            }
        });
    });

    // ============================
    // Scenario 15: mark single as read
    // ============================

    test('标记单条通知为已读', ({ given, when, then }) => {
        givenLoggedIn(given);

        given(/^用户 "([^"]+)" 有 1 条未读通知 "([^"]+)"$/, (username: string, notifId: string) => {
            addNotificationOverrides({
                _id: notifId,
                targetUsername: username,
                isRead: false,
            });
        });

        when(/^用户 "([^"]+)" 标记通知 "([^"]+)" 为已读$/, async (_username: string, notifId: string) => {
            await markAsRead(notifId);
        });

        then(/^通知 "([^"]+)" 的 isRead 为 true$/, (notifId: string) => {
            const notif = getNotificationById(notifId);
            expect(notif).toBeDefined();
            expect(notif.isRead).toBe(true);
        });
    });

    // ============================
    // Scenario 16: mark all as read
    // ============================

    test('标记全部通知为已读', ({ given, when, then }) => {
        givenLoggedIn(given);

        given(/^用户 "([^"]+)" 有 (\d+) 条未读通知$/, (username: string, count: string) => {
            const n = Number(count);
            for (let i = 0; i < n; i++) {
                addNotificationOverrides({
                    targetUsername: username,
                    isRead: false,
                });
            }
        });

        when(/^用户 "([^"]+)" 标记全部通知为已读$/, async (username: string) => {
            await markAllAsRead(username);
        });

        then(/^用户 "([^"]+)" 的所有通知 isRead 为 true$/, (username: string) => {
            const notifs = getNotificationsForUser(username);
            expect(notifs.length).toBeGreaterThan(0);
            for (const n of notifs) {
                expect(n.isRead).toBe(true);
            }
        });
    });

    // ============================
    // Scenario 17: getUnreadCount
    // ============================

    test('获取未读通知数', ({ given, when, then }) => {
        givenLoggedIn(given);

        given(/^用户 "([^"]+)" 有 (\d+) 条未读通知$/, (username: string, count: string) => {
            const n = Number(count);
            for (let i = 0; i < n; i++) {
                addNotificationOverrides({
                    _id: `unread_notif_${i}`,
                    targetUsername: username,
                    sourceUsername: `user_${i}`,
                    isRead: false,
                });
            }
            // Add some read notifications too
            addNotificationOverrides({
                _id: 'read_notif',
                targetUsername: username,
                sourceUsername: 'other',
                isRead: true,
            });
        });

        when(/^用户 "([^"]+)" 查询未读通知数$/, async (username: string) => {
            const count = await getUnreadCount(username);
            scratch['__lastUnreadCount'] = count;
        });

        then(/^返回未读数 (\d+)$/, (expected: string) => {
            expect(scratch['__lastUnreadCount']).toBe(Number(expected));
        });
    });

    // ============================
    // Scenario 18: delete notification
    // ============================

    test('删除通知', ({ given, when, then }) => {
        givenLoggedIn(given);

        given(/^用户 "([^"]+)" 有 1 条通知 "([^"]+)"$/, (username: string, notifId: string) => {
            addNotificationOverrides({
                _id: notifId,
                targetUsername: username,
                isRead: false,
            });
        });

        when(/^用户 "([^"]+)" 删除通知 "([^"]+)"$/, async (_username: string, notifId: string) => {
            await deleteNotification(notifId);
        });

        then(/^gm_forum_notifications 集合中不存在 _id 为 notifB 的记录$/, () => {
            const notif = getNotificationById('notifB');
            expect(notif).toBeUndefined();
        });
    });

    // ============================
    // Scenario 19: DB failure — main operation still succeeds
    // ============================

    test('通知创建失败不影响主操作', ({ given, when, then, and }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author, 'Resilient Post');
            // Set initial comment count to 0
            const post = (stores[COL.forum_posts] || []).find((p: any) => p._id === postId);
            if (post) post.commentCount = 0;
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"（此时通知写入失败）$/, async (commenter: string, postId: string) => {
            // Simulate notification write failure by making the notifications collection throw
            // We do this by overriding the add method for gm_forum_notifications
            const origAdd = mockDB.collection(COL.forum_notifications).add;
            mockDB.collection(COL.forum_notifications).add = () => Promise.reject(new Error('DB write failed'));

            const req: CreateCommentRequest = { postId, content: 'Resilient comment' };
            try {
                await createComment(req, commenter);
            } finally {
                // Restore original
                mockDB.collection(COL.forum_notifications).add = origAdd;
            }
        });

        then(/^评论创建仍然成功$/, () => {
            // Verify comment was written to gm_forum_comments
            const comments = stores[COL.forum_comments] || [];
            expect(comments.length).toBe(1);
        });

        and(/^帖子 "([^"]+)" 的 commentCount 增加了 (\d+)$/, (postId: string, inc: string) => {
            expect(getPostCommentCount(postId)).toBe(Number(inc));
        });
    });

    // ============================
    // Scenario 20: delete_comment — notify comment author with preview
    // ============================

    test('删除评论时通知评论作者，并包含评论内容预览', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        and(/^帖子 "([^"]+)" 有评论 "([^"]+)"，作者为 "([^"]*)"，内容为 "([^"]+)"$/, (postId: string, commentId: string, author: string, content: string) => {
            addCommentWithContent(commentId, postId, author, content);
        });

        when(/^用户 "([^"]+)" 删除评论 "([^"]+)"（帖子 "([^"]+)"）$/, async (deleter: string, commentId: string, postId: string) => {
            await deleteComment(commentId, postId, deleter);
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
            // Store found notification for subsequent assertions
            scratch['__lastFoundNotif'] = found;
        });

        and(/^该通知的 commentPreview 为 "([^"]+)"$/, (expectedPreview: string) => {
            const notif = scratch['__lastFoundNotif'] as FakeDoc;
            expect(notif).toBeDefined();
            expect(notif.commentPreview).toBe(expectedPreview);
        });
    });

    // ============================
    // Scenario 21: Edit post — notify all admins + post author (ordinary user edits another's post)
    // ============================

    test('普通用户编辑别人的帖子时通知所有管理员和帖子作者', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 编辑帖子 "([^"]+)"，修改标题为 "([^"]+)"$/, async (editor: string, postId: string, _title: string) => {
            const req: UpdatePostRequest = { title: _title };
            await updatePost(postId, req, editor);
            // Drain microtasks so nested async notification creation (getAllAdminUsernames) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        // Third assertion: notify admin2
        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Scenario 22: Edit own post as admin — no edit_post notifications
    // ============================

    test('管理员编辑自己的帖子不产生任何 edit_post 通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 编辑帖子 "([^"]+)"，修改标题为 "([^"]+)"$/, async (editor: string, postId: string, _title: string) => {
            const req: UpdatePostRequest = { title: _title };
            await updatePost(postId, req, editor);
            // Drain microtasks so nested async notification creation completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中不存在 type 为 (\w+) 且 sourceUsername 为 "([^"]+)" 的记录$/, (type: string, sourceUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.sourceUsername === sourceUsername,
            );
            expect(found).toBeUndefined();
        });
    });

    // ============================
    // Scenario 23: Delete post — notify all admins + post author (ordinary user deletes another's post)
    // ============================

    test('普通用户删除别人的帖子时通知所有管理员和帖子作者', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 删除帖子 "([^"]+)"$/, async (deleter: string, postId: string) => {
            await deletePost(postId, deleter);
            // Drain microtasks so nested async notification creation (getAllAdminUsernames) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        // Third assertion: notify admin2
        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Scenario 24: Delete another's post as admin — notify other admins + post author (not self)
    // ============================

    test('管理员删除别人的帖子时通知其他管理员和帖子作者（不通知自己）', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 删除帖子 "([^"]+)"$/, async (deleter: string, postId: string) => {
            await deletePost(postId, deleter);
            // Drain microtasks so nested async notification creation (getAllAdminUsernames) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中不存在 type 为 (\w+) 且 targetUsername 为 "([^"]+)" 的记录$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeUndefined();
        });
    });

    // ============================
    // Dedup Scenario 1: 管理员帖子 + 用户顶层评论 → 管理员只收到 comment_post（不重复 new_comment）
    // ============================

    test('管理员帖子 + 用户顶层评论 → 管理员只收到 comment_post（不重复 new_comment）', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            // Drain microtasks so nested async notification creation completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中不存在 type 为 (\w+) 且 targetUsername 为 ([^"]+) 的记录$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeUndefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Dedup Scenario 2: 管理员发帖+管理员评论+用户回复 → 管理员只收到 reply_comment
    // ============================

    test('管理员发帖+管理员评论+用户回复 → 管理员只收到 reply_comment（不重复 comment_post 和 new_comment）', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        and(/^帖子 "([^"]+)" 有评论 "([^"]+)"，作者为 "([^"]+)"$/, (postId: string, commentId: string, author: string) => {
            addComment(commentId, postId, author);
        });

        when(/^用户 "([^"]+)" 回复评论 "([^"]+)" \(帖子 "([^"]+)"\)，内容为 "([^"]+)"$/, async (commenter: string, parentCommentId: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = {
                postId,
                content: _content,
                parentId: parentCommentId,
            };
            await createComment(req, commenter);
            // Drain microtasks so nested async notification creation (getCommentsByPost) completes
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
            if (expected.commentId === '(存在)') {
                expect(found.commentId).toBeDefined();
            }
        });

        and(/^gm_forum_notifications 集合中不存在 type 为 (\w+) 且 targetUsername 为 ([^"]+) 的记录$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeUndefined();
        });

        and(/^gm_forum_notifications 集合中不存在 type 为 (\w+) 且 targetUsername 为 ([^"]+) 的记录$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeUndefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Dedup Scenario 3: 普通用户评论普通帖子 → 帖子作者收到 comment_post（不产生 new_comment 误伤）
    // ============================

    test('普通用户评论普通帖子 → 帖子作者收到 comment_post（不产生 new_comment 误伤）', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中不存在 type 为 (\w+) 且 targetUsername 为 ([^"]+) 的记录$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeUndefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Dedup Scenario 4: 普通用户回复普通用户评论 → 双方各收一条（comment_post + reply_comment 类型不同共存）
    // ============================

    test('普通用户回复普通用户的评论 → 双方各收一条不重复', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        and(/^帖子 "([^"]+)" 有评论 "([^"]+)"，作者为 "([^"]+)"$/, (postId: string, commentId: string, author: string) => {
            addComment(commentId, postId, author);
        });

        when(/^用户 "([^"]+)" 回复评论 "([^"]+)" \(帖子 "([^"]+)"\)，内容为 "([^"]+)"$/, async (commenter: string, parentCommentId: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = {
                postId,
                content: _content,
                parentId: parentCommentId,
            };
            await createComment(req, commenter);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
            scratchDocs['__dedupFoundNotifs'] = scratchDocs['__dedupFoundNotifs'] || [];
            scratchDocs['__dedupFoundNotifs'].push(found);
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
            scratchDocs['__dedupFoundNotifs'] = scratchDocs['__dedupFoundNotifs'] || [];
            scratchDocs['__dedupFoundNotifs'].push(found);
        });

        and(/^存在以上两条记录且 type 不同$/, () => {
            const founds: FakeDoc[] = scratchDocs['__dedupFoundNotifs'] || [];
            expect(founds.length).toBe(2);
            expect(founds[0].type).not.toBe(founds[1].type);
            expect(founds[0].targetUsername).toBe(founds[1].targetUsername);
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Dedup Scenario 5: 非管理员评论非管理员帖子 → 管理员仍应收到 new_comment
    // ============================

    test('非管理员评论非管理员帖子 → 管理员仍应收到 new_comment', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });
    });

    // ============================
    // Dedup Scenario 6: 用户多次评论同一帖 → 同一 target 收多条（不同 commentId 不误伤）
    // ============================

    test('用户多次评论同一帖 → 同一 target 可收到多条通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        and(/^用户 "([^"]+)" 再次评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中 type 为 (\w+) 且 targetUsername 为 ([^"]+) 且 sourceUsername 为 ([^"]+) 的记录有 (\d+) 条$/, (type: string, targetUsername: string, sourceUsername: string, count: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const filtered = notifs.filter((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername &&
                n.sourceUsername === sourceUsername,
            );
            expect(filtered.length).toBe(Number(count));
            scratchDocs['__dedupCountedNotifs'] = filtered;
        });

        and(/^两条记录的 commentPreview 不同$/, () => {
            const filtered: FakeDoc[] = scratchDocs['__dedupCountedNotifs'] || [];
            expect(filtered.length).toBe(2);
            expect(filtered[0].commentPreview).not.toBe(filtered[1].commentPreview);
        });

        and(/^gm_forum_notifications 集合中不存在 type 为 (\w+) 且 targetUsername 为 ([^"]+) 的记录$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeUndefined();
        });
    });

    // ============================
    // Dedup Scenario 7: 管理员评论自己的帖子不产生通知
    // ============================

    test('管理员评论自己的帖子不产生通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 (\w+) 的记录$/, (type: string) => {
            expect(countNotificationsByType(type)).toBe(0);
        });

        and(/^gm_forum_notifications 集合中不存在任何 type 为 (\w+) 的记录$/, (type: string) => {
            expect(countNotificationsByType(type)).toBe(0);
        });

        and(/^gm_forum_notifications 集合中不存在任何 type 为 (\w+) 的记录$/, (type: string) => {
            expect(countNotificationsByType(type)).toBe(0);
        });
    });

    // ============================
    // Dedup Scenario 8: 用户回复自己的评论不产生通知（admin1 仍收 comment_post，不收 new_comment）
    // ============================

    test('用户回复自己的评论不产生通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        and(/^帖子 "([^"]+)" 有评论 "([^"]+)"，作者为 "([^"]+)"$/, (postId: string, commentId: string, author: string) => {
            addComment(commentId, postId, author);
        });

        when(/^用户 "([^"]+)" 回复评论 "([^"]+)" \(帖子 "([^"]+)"\)，内容为 "([^"]+)"$/, async (commenter: string, parentCommentId: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = {
                postId,
                content: _content,
                parentId: parentCommentId,
            };
            await createComment(req, commenter);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中不存在任何 type 为 (\w+) 且 sourceUsername 为 ([^"]+) 且 targetUsername 为 ([^"]+) 的记录$/, (type: string, sourceUsername: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.sourceUsername === sourceUsername &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeUndefined();
        });

        and(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中不存在 type 为 (\w+) 且 targetUsername 为 ([^"]+) 的记录$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeUndefined();
        });
    });

    // ============================
    // Dedup Scenario 9: 评论去重不影响订阅者通知
    // ============================

    test('评论去重不影响订阅者通知', ({ given, and, when, then }) => {
        givenLoggedIn(given);

        given(/^管理员用户 "([^"]+)" 存在$/, (adminName: string) => {
            addForumUser(adminName, 'admin');
        });

        and(/^用户 "([^"]+)" 不是管理员$/, (username: string) => {
            addForumUser(username, 'user');
        });

        and(/^帖子 "([^"]+)" 存在，作者为 "([^"]+)"$/, (postId: string, author: string) => {
            addPost(postId, author);
        });

        and(/^用户 "([^"]+)" 订阅了帖子 "([^"]+)"$/, async (username: string, postId: string) => {
            await subscribeToPost(postId, username);
        });

        when(/^用户 "([^"]+)" 评论帖子 "([^"]+)"，内容为 "([^"]+)"$/, async (commenter: string, postId: string, _content: string) => {
            const req: CreateCommentRequest = { postId, content: _content };
            await createComment(req, commenter);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            await new Promise<void>(resolve => setTimeout(resolve, 0));
        });

        then(/^gm_forum_notifications 集合中存在一条记录:/, (dataTable: DataTableRow[]) => {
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
                (expected.postId === undefined || n.postId === expected.postId) &&
                (expected.commentId === undefined || expected.commentId === '(存在)' || n.commentId === expected.commentId),
            );
            expect(found).toBeDefined();
        });

        and(/^gm_forum_notifications 集合中 type 为 (\w+) 且 targetUsername 为 ([^"]+) 的记录存在$/, (type: string, targetUsername: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const found = notifs.find((n: any) =>
                n.type === type &&
                n.targetUsername === targetUsername,
            );
            expect(found).toBeDefined();
        });

        and(/^管理员 ([^"]+) 的 (\w+) 通知不重复$/, (adminName: string, type: string) => {
            const notifs = stores[COL.forum_notifications] || [];
            const filtered = notifs.filter((n: any) =>
                n.type === type &&
                n.targetUsername === adminName,
            );
            expect(filtered.length).toBe(1);
        });
    });

    // ============================================================
    // 回归 — 云函数不可用时逐条降级
    // ============================================================

    test('云函数 gm-forum-notifications 不可用时逐条降级仍标记已读', ({ given, when, then, and }) => {
        givenLoggedIn(given);

        given(/^用户 "([^"]+)" 有一条未读通知 "([^"]+)" 关联帖子 "([^"]+)"$/, (username: string, notifId: string, postId: string) => {
            addPost(postId, 'bob', 'Fallback Post');
            const notifs = (stores[COL.forum_notifications] = stores[COL.forum_notifications] || []);
            notifs.push({
                _id: notifId,
                type: 'comment_post',
                targetUsername: username,
                sourceUsername: 'bob',
                postId,
                postTitle: 'Fallback Post',
                isRead: false,
                createdAt: Date.now(),
            });
        });

        and('通知云函数 gm-forum-notifications 调用会抛错', () => {
            mockCallFunction.mockRejectedValue(new Error('gm-forum-notifications unavailable'));
        });

        when(/^用户 "([^"]+)" 打开帖子 "([^"]+)" 触发按帖已读$/, async (username: string, postId: string) => {
            await markAsReadByPost(username, postId);
        });

        then(/^通知 "([^"]+)" 的 isRead 应为 true$/, (notifId: string) => {
            const notif = (stores[COL.forum_notifications] || []).find((n: any) => n._id === notifId);
            expect(notif).toBeDefined();
            expect(notif.isRead).toBe(true);
        });
    });
});
