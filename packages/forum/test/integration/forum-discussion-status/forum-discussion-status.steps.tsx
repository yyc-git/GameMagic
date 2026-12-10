// test-change: F10 测试类型收窄：查询操作符 Record 宽注解改为 QueryOperator，未改既有断言
// bug-files: packages/forum/src/api/forumService.ts, packages/forum/src/utils/discussionStatus.ts, packages/forum/src/components/post/PostCard.tsx, packages/forum/src/utils/notification.tsx, packages/forum/src/i18n/useForumI18n.ts, packages/forum/src/components/notification/NotificationDrawer.tsx, packages/forum/src/components/editor/ForumEditor.tsx
/**
 * BDD step definitions for 论坛讨论分区帖子状态（开放中 / 已关闭）.
 *
 * 数据层场景 mock CloudBase SDK（不可测外部环境），直接调用真实 forumService；
 * UI 场景直接渲染真实 PostCard / TagPostsPage，断言可见文本与查询条件。
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { QueryOperator } from '../../helpers/fakeStore';

// ============================================================
// CloudBase SDK mock — in-memory stores simulating TDS behavior
// ============================================================

type StoreRow = Record<string, unknown> & { _id: string };

const stores: Record<string, StoreRow[]> = {};
const recordedFilters: Array<Record<string, unknown>> = [];
let idCounter = 1;

function isInc(value: unknown): value is { __inc: number } {
    return typeof value === 'object' && value !== null && '__inc' in value;
}

function isNeq(value: unknown): value is { __neq: unknown } {
    return typeof value === 'object' && value !== null && '__neq' in value;
}

function isIn(value: unknown): value is { __in: unknown[] } {
    return typeof value === 'object' && value !== null && '__in' in value;
}

function matchesFilter(item: StoreRow, filter: Record<string, unknown>): boolean {
    for (const [key, value] of Object.entries(filter)) {
        if (isNeq(value)) {
            if (item[key] === value.__neq) return false;
            continue;
        }
        if (isIn(value)) {
            if (!value.__in.includes(item[key])) return false;
            continue;
        }
        if (typeof value === 'object' && value !== null) {
            const op = value as QueryOperator;
            if ('__gt' in op) { if (!(item[key] > op.__gt)) return false; continue; }
            if ('__gte' in op) { if (!(item[key] >= op.__gte)) return false; continue; }
            if ('__lt' in op) { if (!(item[key] < op.__lt)) return false; continue; }
            if ('__lte' in op) { if (!(item[key] <= op.__lte)) return false; continue; }
            if ('__nin' in op) { if (op.__nin.includes(item[key])) return false; continue; }
            if ('__eq' in op) { if (item[key] !== op.__eq) return false; continue; }
        }
        if (item[key] !== value) return false;
    }
    return true;
}

function makeDocRef(collectionName: string, docId: string) {
    return {
        get: () => {
            const collection = stores[collectionName] || [];
            const row = collection.find(item => item._id === docId);
            return Promise.resolve({ data: row || null });
        },
        update: (data: Record<string, unknown>) => {
            const collection = stores[collectionName] || [];
            const row = collection.find(item => item._id === docId);
            if (row) {
                for (const [key, value] of Object.entries(data)) {
                    if (isInc(value)) {
                        row[key] = (Number(row[key]) || 0) + value.__inc;
                    } else {
                        row[key] = value;
                    }
                }
            }
            return Promise.resolve({ updated: 1 });
        },
        set: (data: Record<string, unknown>) => {
            const collection = stores[collectionName] || [];
            const row = collection.find(item => item._id === docId);
            if (row) {
                Object.assign(row, data, { _id: docId });
            } else {
                collection.push({ ...data, _id: docId });
            }
            return Promise.resolve({ updated: 1 });
        },
    };
}

interface QueryApi {
    where: (filter: Record<string, unknown>) => QueryApi;
    orderBy: (field: string, direction?: 'asc' | 'desc') => QueryApi;
    skip: (count: number) => QueryApi;
    limit: (count: number) => QueryApi;
    get: () => Promise<{ data: StoreRow[] }>;
    count: () => Promise<{ total: number }>;
}

function makeQuery(
    collectionName: string,
    filters: Array<Record<string, unknown>>,
    skipCount = 0,
    limitCount?: number,
): QueryApi {
    const collect = (): StoreRow[] => {
        let rows = [...(stores[collectionName] || [])];
        for (const filter of filters) {
            rows = rows.filter(item => matchesFilter(item, filter));
        }
        if (skipCount > 0) rows = rows.slice(skipCount);
        if (limitCount !== undefined) rows = rows.slice(0, limitCount);
        return rows;
    };
    const api: QueryApi = {
        where: filter => makeQuery(collectionName, [...filters, filter], skipCount, limitCount),
        orderBy: () => api,
        skip: count => makeQuery(collectionName, filters, count, limitCount),
        limit: count => makeQuery(collectionName, filters, skipCount, count),
        get: () => Promise.resolve({ data: collect() }),
        count: () => Promise.resolve({ total: collect().length }),
    };
    return api;
}

const mockDB = {
    command: {
        inc: (count: number) => ({ __inc: count }),
        remove: () => ({ __remove: true }),
        eq: (value: unknown) => ({ __eq: value }),
        neq: (value: unknown) => ({ __neq: value }),
        in: (values: unknown[]) => ({ __in: values }),
        nin: (values: unknown[]) => ({ __nin: values }),
        gt: (value: unknown) => ({ __gt: value }),
        gte: (value: unknown) => ({ __gte: value }),
        lt: (value: unknown) => ({ __lt: value }),
        lte: (value: unknown) => ({ __lte: value }),
    },
    collection: (collectionName: string) => {
        if (!stores[collectionName]) stores[collectionName] = [];
        return {
            add: (data: Record<string, unknown>) => {
                const _id = String(idCounter++);
                stores[collectionName].push({ ...data, _id });
                return Promise.resolve({ id: _id });
            },
            doc: (docId: string) => makeDocRef(collectionName, docId),
            orderBy: (_field: string, _dir?: 'asc' | 'desc') => makeQuery(collectionName, []),
            where: (filter: Record<string, unknown>) => {
                recordedFilters.push(filter);
                return makeQuery(collectionName, [filter]);
            },
        };
    },
};

jest.mock('../../../src/api/cloudbase', () => ({
    ensureDB: () => Promise.resolve(mockDB),
    getCurrentUID: () => Promise.resolve('mock-uid'),
    ensureAuthenticated: () => Promise.resolve(),
    initCloudBase: () => Promise.resolve(),
    ensureCollection: () => Promise.resolve(true),
}));

import React from 'react';
import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { List } from 'immutable';
import type { ForumPost, ForumTag, ForumNotification, DiscussionStatus } from '../../../src/types';
import { COLLECTION_NAMES } from '../../../src/types';
import {
    createPost,
    setDiscussionStatus,
    getPostList,
    getAllTags,
    updatePost,
} from '../../../src/api/forumService';
import { resolveDiscussionStatus, DISCUSSION_TAG_NAME } from '../../../src/utils/discussionStatus';
import { PostCard } from '../../../src/components/post/PostCard';
import { getNotificationIcon } from '../../../src/utils/notification';
import { getNotificationTypeText } from '../../../src/components/notification/NotificationDrawer';
import { ForumEditor } from '../../../src/components/editor/ForumEditor';
import { t, setLanguage, ForumLanguageKey } from '../../../src/i18n/useForumI18n';
import { TagPostsPage } from '../../../src/pages/TagPostsPage';
import { renderWithProviders } from '../../helpers/renderWithProviders';

jest.setTimeout(20000);

const feature = loadFeature('test/integration/forum-discussion-status/forum-discussion-status.feature');

const DISCUSSION_TAG_ID = 'tag-discussion';
const GUIDE_TAG_ID = 'tag-guide';

let createdIds: Record<string, string> = {};
let uiPosts: Record<string, ForumPost> = {};
let queryResults: ForumPost[] = [];
let allTags: ForumTag[] = [];
let resolvedStatus: DiscussionStatus | '' = '';
let notificationText = '';
let editorContainer: HTMLElement | null = null;

function resetEnvironment(): void {
    for (const key of Object.keys(stores)) delete stores[key];
    recordedFilters.length = 0;
    idCounter = 1;
    createdIds = {};
    uiPosts = {};
    queryResults = [];
    allTags = [];
    resolvedStatus = '';
    notificationText = '';
    editorContainer = null;
    setLanguage('zh');
}

function seed(collectionName: string, row: object): void {
    const record = row as Record<string, unknown>;
    if (!stores[collectionName]) stores[collectionName] = [];
    stores[collectionName].push({ ...record, _id: String(record._id) });
}

function seedTag(id: string, name: string): void {
    seed(COLLECTION_NAMES.forum_tags, {
        _id: id,
        name,
        color: '#000000',
        description: name,
        sortOrder: 2,
        postCount: 0,
    });
}

function seedUser(username: string, role?: string): void {
    seed(COLLECTION_NAMES.forum_users, {
        _id: `user-${username}`,
        username,
        postCount: 0,
        ...(role ? { role } : {}),
    });
}

function makePost(overrides: Partial<ForumPost> & { _id: string }): ForumPost {
    return {
        _id: overrides._id,
        title: overrides._id,
        content: 'content',
        contentPreview: 'content',
        authorId: 'uid',
        authorName: 'player1',
        tagId: DISCUSSION_TAG_ID,
        tagName: DISCUSSION_TAG_NAME,
        isPinned: false,
        isEssence: false,
        bugStatus: null,
        qaStatus: null,
        suggestionStatus: null,
        helpStatus: null,
        priority: 'low',
        viewCount: 0,
        commentCount: 0,
        likeCount: 0,
        imageIds: [],
        createdAt: 0,
        updatedAt: 0,
        lastReplyAt: 0,
        ...overrides,
    };
}

function getRow(collectionName: string, id: string): Record<string, unknown> | undefined {
    return (stores[collectionName] || []).find(row => row._id === id);
}

function notifications(): StoreRow[] {
    return stores[COLLECTION_NAMES.forum_notifications] || [];
}

function latestTagFilter(): Record<string, unknown> | undefined {
    return [...recordedFilters]
        .reverse()
        .find(filter => filter.tagName === DISCUSSION_TAG_NAME);
}

async function selectDiscussionFilter(label: string): Promise<void> {
    const filter = document.querySelector('.tag-posts-discussion-filter');
    expect(filter).not.toBeNull();
    recordedFilters.length = 0;
    const labelEl = within(filter as HTMLElement).getByText(label);
    const item = labelEl.closest('.ant-segmented-item');
    const input = item?.querySelector<HTMLInputElement>('input.ant-segmented-item-input');
    expect(input).not.toBeNull();
    await act(async () => {
        input?.click();
    });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function renderEditor(showDiscussionStatus: boolean, tagName: string): ReturnType<typeof render> {
    const tagId = tagName === DISCUSSION_TAG_NAME ? DISCUSSION_TAG_ID : GUIDE_TAG_ID;
    const tag: ForumTag = {
        _id: tagId,
        name: tagName,
        color: '#000',
        description: '',
        sortOrder: 2,
        postCount: 0,
    };
    return render(
        <ForumEditor
            title="标题"
            content="内容"
            tags={[tag]}
            selectedTagId={tagId}
            username="player1"
            discussionStatus="open"
            showDiscussionStatus={showDiscussionStatus}
            onTitleChange={() => {}}
            onContentChange={() => {}}
            onTagChange={() => {}}
        />,
    );
}

function registerBackground(given: (pattern: RegExp, fn: () => void) => void): void {
    given(/^论坛测试环境已就绪$/, () => {
        // resetEnvironment 已由 beforeEach 完成
    });
}

defineFeature(feature, (test) => {
    beforeEach(() => {
        resetEnvironment();
    });

    test('新建讨论分区帖子默认写入开放中', ({ given, when, then, and }) => {
        registerBackground(given);
        given(/^用户 "([^"]+)" 已登录$/, (username: string) => {
            seedUser(username);
        });

        and(/^标签 "([^"]+)" 存在$/, (tagName: string) => {
            seedTag(tagName === DISCUSSION_TAG_NAME ? DISCUSSION_TAG_ID : GUIDE_TAG_ID, tagName);
        });

        when(/^用户 "([^"]+)" 在标签 "([^"]+)" 下创建帖子 "([^"]+)"$/, async (username: string, tagName: string, label: string) => {
            const tagId = tagName === DISCUSSION_TAG_NAME ? DISCUSSION_TAG_ID : GUIDE_TAG_ID;
            const post = await createPost({ title: label, content: 'content', tagId }, username);
            createdIds[label] = String(post._id);
        });

        then(/^帖子 "([^"]+)" 的 discussionStatus 为 "([^"]+)"$/, (label: string, expected: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, createdIds[label]);
            expect(row?.discussionStatus).toBe(expected);
        });

        and(/^帖子 "([^"]+)" 的 tagName 为 "([^"]+)"$/, (label: string, expected: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, createdIds[label]);
            expect(row?.tagName).toBe(expected);
        });
    });

    test('新建非讨论分区帖子不写入讨论状态字段', ({ given, when, then }) => {
        registerBackground(given);
        given(/^用户 "([^"]+)" 已登录$/, (username: string) => {
            seedUser(username);
        });

        given(/^标签 "([^"]+)" 存在$/, (tagName: string) => {
            seedTag(GUIDE_TAG_ID, tagName);
        });

        when(/^用户 "([^"]+)" 在标签 "([^"]+)" 下创建帖子 "([^"]+)"$/, async (username: string, tagName: string, label: string) => {
            const tagId = tagName === DISCUSSION_TAG_NAME ? DISCUSSION_TAG_ID : GUIDE_TAG_ID;
            const post = await createPost({ title: label, content: 'content', tagId }, username);
            createdIds[label] = String(post._id);
        });

        then(/^帖子 "([^"]+)" 不存在 discussionStatus 字段$/, (label: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, createdIds[label]);
            expect(row).toBeDefined();
            expect(row && 'discussionStatus' in row).toBe(false);
        });
    });

    test('存量讨论帖缺少状态字段时归一为开放中', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^标签 "([^"]+)" 存在$/, (tagName: string) => {
            seedTag(DISCUSSION_TAG_ID, tagName);
        });

        and(/^存量讨论帖 "([^"]+)" 没有 discussionStatus 字段$/, (label: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({ _id: label }));
        });

        when(/^解析帖子 "([^"]+)" 的讨论状态$/, (label: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, label);
            resolvedStatus = resolveDiscussionStatus({
                discussionStatus: row?.discussionStatus as DiscussionStatus | undefined,
            });
        });

        then(/^解析结果为 "([^"]+)"$/, (expected: string) => {
            expect(resolvedStatus).toBe(expected);
        });
    });

    test('状态字段为 undefined 时归一为开放中', ({ given, when, then }) => {
        registerBackground(given);
        given(/^讨论帖 "([^"]+)" 的 discussionStatus 为 undefined$/, (label: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({ _id: label, discussionStatus: undefined }));
        });

        when(/^解析帖子 "([^"]+)" 的讨论状态$/, (label: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, label);
            resolvedStatus = resolveDiscussionStatus({
                discussionStatus: row?.discussionStatus as DiscussionStatus | undefined,
            });
        });

        then(/^解析结果为 "([^"]+)"$/, (expected: string) => {
            expect(resolvedStatus).toBe(expected);
        });
    });

    test('作者关闭自己的讨论帖不发通知且不记录最后编辑者', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^用户 "([^"]+)" 已登录$/, (username: string) => {
            seedUser(username);
        });

        and(/^讨论帖 "([^"]+)" 存在，作者是 "([^"]+)"，discussionStatus 为 "([^"]+)"$/, (label: string, author: string, status: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({
                _id: label,
                authorName: author,
                discussionStatus: status as DiscussionStatus,
            }));
        });

        when(/^用户 "([^"]+)" 把帖子 "([^"]+)" 的讨论状态切换为 "([^"]+)"$/, async (operator: string, label: string, status: string) => {
            await setDiscussionStatus(label, status as DiscussionStatus, operator);
        });

        then(/^帖子 "([^"]+)" 的 discussionStatus 为 "([^"]+)"$/, (label: string, expected: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, label);
            expect(row?.discussionStatus).toBe(expected);
        });

        and(/^帖子 "([^"]+)" 没有 lastEditedBy 字段$/, (label: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, label);
            expect(row).toBeDefined();
            expect(row && 'lastEditedBy' in row).toBe(false);
        });

        and(/^gm_forum_notifications 中不存在 type 为 "([^"]+)" 且 sourceUsername 为 "([^"]+)" 的通知$/, (type: string, source: string) => {
            expect(notifications().some(item => item.type === type && item.sourceUsername === source)).toBe(false);
        });
    });

    test('作者重新开放自己的讨论帖', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^用户 "([^"]+)" 已登录$/, (username: string) => {
            seedUser(username);
        });

        and(/^讨论帖 "([^"]+)" 存在，作者是 "([^"]+)"，discussionStatus 为 "([^"]+)"$/, (label: string, author: string, status: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({
                _id: label,
                authorName: author,
                discussionStatus: status as DiscussionStatus,
            }));
        });

        when(/^用户 "([^"]+)" 把帖子 "([^"]+)" 的讨论状态切换为 "([^"]+)"$/, async (operator: string, label: string, status: string) => {
            await setDiscussionStatus(label, status as DiscussionStatus, operator);
        });

        then(/^帖子 "([^"]+)" 的 discussionStatus 为 "([^"]+)"$/, (label: string, expected: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, label);
            expect(row?.discussionStatus).toBe(expected);
        });
    });

    test('管理员关闭他人讨论帖并通知作者', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^管理员 "([^"]+)" 已登录$/, (username: string) => {
            seedUser(username, 'admin');
        });

        and(/^讨论帖 "([^"]+)" 存在，作者是 "([^"]+)"，discussionStatus 为 "([^"]+)"$/, (label: string, author: string, status: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({
                _id: label,
                authorName: author,
                discussionStatus: status as DiscussionStatus,
            }));
        });

        when(/^管理员 "([^"]+)" 把帖子 "([^"]+)" 的讨论状态切换为 "([^"]+)"$/, async (operator: string, label: string, status: string) => {
            await setDiscussionStatus(label, status as DiscussionStatus, operator);
        });

        then(/^帖子 "([^"]+)" 的 discussionStatus 为 "([^"]+)"$/, (label: string, expected: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, label);
            expect(row?.discussionStatus).toBe(expected);
        });

        and(/^帖子 "([^"]+)" 的 lastEditedBy 为 "([^"]+)"$/, (label: string, expected: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, label);
            expect(row?.lastEditedBy).toBe(expected);
        });

        and(/^gm_forum_notifications 中存在一条通知:$/, async () => {
            await waitFor(() => {
                expect(notifications().some(item =>
                    item.type === 'discussion_status_closed'
                    && item.targetUsername === 'player2'
                    && item.sourceUsername === 'admin'
                    && item.postId === 'postB'
                )).toBe(true);
            });
        });
    });

    test('非作者非管理员不能修改讨论状态', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^用户 "([^"]+)" 已登录且不是管理员$/, (username: string) => {
            seedUser(username);
        });

        and(/^讨论帖 "([^"]+)" 存在，作者是 "([^"]+)"，discussionStatus 为 "([^"]+)"$/, (label: string, author: string, status: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({
                _id: label,
                authorName: author,
                discussionStatus: status as DiscussionStatus,
            }));
        });

        when(/^用户 "([^"]+)" 把帖子 "([^"]+)" 的讨论状态切换为 "([^"]+)"$/, async (operator: string, label: string, status: string) => {
            await setDiscussionStatus(label, status as DiscussionStatus, operator);
        });

        then(/^帖子 "([^"]+)" 的 discussionStatus 仍为 "([^"]+)"$/, (label: string, expected: string) => {
            const row = getRow(COLLECTION_NAMES.forum_posts, label);
            expect(row?.discussionStatus).toBe(expected);
        });

        and(/^gm_forum_notifications 中不存在 type 为 "([^"]+)" 的通知$/, (type: string) => {
            expect(notifications().some(item => item.type === type)).toBe(false);
        });
    });

    test('列表卡片按分区显示讨论状态标签', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^讨论帖 "([^"]+)" 的 discussionStatus 为 "([^"]+)"$/, (label: string, status: string) => {
            uiPosts[label] = makePost({
                _id: label,
                title: label,
                discussionStatus: status as DiscussionStatus,
            });
        });

        and(/^讨论帖 "([^"]+)" 的 discussionStatus 为 "([^"]+)"$/, (label: string, status: string) => {
            uiPosts[label] = makePost({
                _id: label,
                title: label,
                discussionStatus: status as DiscussionStatus,
            });
        });

        and(/^攻略帖 "([^"]+)" 存在$/, (label: string) => {
            uiPosts[label] = makePost({
                _id: label,
                title: label,
                tagId: GUIDE_TAG_ID,
                tagName: '攻略',
            });
        });

        when(/^渲染帖子卡片列表$/, async () => {
            await act(async () => {
                render(
                    <MemoryRouter>
                    <div>
                        {Object.entries(uiPosts).map(([label, post]) => (
                            <div key={label} data-testid={`card-${label}`}>
                                <PostCard post={post} currentLang="zh" />
                            </div>
                        ))}
                    </div>
                    </MemoryRouter>
                );
            });
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 0));
            });
        });

        then(/^卡片 "([^"]+)" 显示讨论状态标签 "([^"]+)"$/, (label: string, text: string) => {
            const card = screen.getByTestId(`card-${label}`);
            expect(within(card).queryByText(text)).not.toBeNull();
            expect(card.querySelector('.post-discussion-status-tag')).not.toBeNull();
        });

        and(/^卡片 "([^"]+)" 显示讨论状态标签 "([^"]+)"$/, (label: string, text: string) => {
            const card = screen.getByTestId(`card-${label}`);
            expect(within(card).queryByText(text)).not.toBeNull();
            expect(card.querySelector('.post-discussion-status-tag')).not.toBeNull();
        });

        and(/^卡片 "([^"]+)" 不显示讨论状态标签$/, (label: string) => {
            const card = screen.getByTestId(`card-${label}`);
            expect(card.querySelector('.post-discussion-status-tag')).toBeNull();
        });
    });

    test('讨论分区渲染状态筛选并传递正确查询参数', ({ given, when, then }) => {
        registerBackground(given);
        given(/^标签 "([^"]+)" 存在$/, (tagName: string) => {
            seedTag(DISCUSSION_TAG_ID, tagName);
        });

        when(/^用户打开讨论分区页面$/, async () => {
            await act(async () => {
                renderWithProviders(
                    <Routes>
                        <Route path="/tag/:tagName" element={<TagPostsPage />} />
                    </Routes>,
                    {
                        preloadedState: {
                            auth: { isLoggedIn: true, username: 'player1', loading: false },
                            forum: {
                                tags: List([{
                                    _id: DISCUSSION_TAG_ID,
                                    name: DISCUSSION_TAG_NAME,
                                    color: '#000000',
                                    description: '游戏讨论',
                                    sortOrder: 2,
                                    postCount: 0,
                                }]),
                                tagsLoading: false,
                                tagsError: null,
                            },
                        },
                        initialRoute: `/tag/${encodeURIComponent(DISCUSSION_TAG_NAME)}`,
                    },
                );
            });
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 0));
            });
            await waitFor(() => {
                expect(document.querySelector('.tag-posts-discussion-filter')).not.toBeNull();
            });
        });

        then(/^页面渲染讨论状态筛选选项 "([^"]+)"、"([^"]+)"、"([^"]+)"$/, (all: string, open: string, closed: string) => {
            const filter = document.querySelector('.tag-posts-discussion-filter');
            expect(filter).not.toBeNull();
            const text = filter?.textContent || '';
            expect(text).toContain(all);
            expect(text).toContain(open);
            expect(text).toContain(closed);
        });

        when(/^用户在讨论分区选择筛选 "([^"]+)"$/, async (label: string) => {
            await selectDiscussionFilter(label);
        });

        then(/^getPostList 收到 discussionStatus 为 "([^"]+)"$/, async (expected: string) => {
            await waitFor(() => {
                const filter = latestTagFilter();
                expect(filter).toBeDefined();
                if (expected === 'open') {
                    // open 用 neq('closed')，让缺字段存量帖命中
                    expect(filter?.discussionStatus).toEqual({ __neq: 'closed' });
                } else {
                    expect(filter?.discussionStatus).toBe(expected);
                }
            });
        });

        when(/^用户选择筛选 "([^"]+)"$/, async (label: string) => {
            await selectDiscussionFilter(label);
        });

        then(/^getPostList 收到 discussionStatus 为 "([^"]+)"$/, async (expected: string) => {
            await waitFor(() => {
                const filter = latestTagFilter();
                expect(filter).toBeDefined();
                if (expected === 'open') {
                    // open 用 neq('closed')，让缺字段存量帖命中
                    expect(filter?.discussionStatus).toEqual({ __neq: 'closed' });
                } else {
                    expect(filter?.discussionStatus).toBe(expected);
                }
            });
        });

        when(/^用户选择筛选 "([^"]+)"$/, async (label: string) => {
            await selectDiscussionFilter(label);
        });

        then(/^getPostList 未收到 discussionStatus 参数$/, async () => {
            await waitFor(() => {
                const filter = latestTagFilter();
                expect(filter).toBeDefined();
                expect(filter?.discussionStatus).toBeUndefined();
            });
        });
    });

    test('按开放中筛选时包含缺少状态字段的存量讨论帖', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^标签 "([^"]+)" 存在$/, (tagName: string) => {
            seedTag(DISCUSSION_TAG_ID, tagName);
        });

        and(/^讨论帖 "([^"]+)" 的 discussionStatus 为 "([^"]+)"$/, (label: string, status: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({
                _id: label,
                discussionStatus: status as DiscussionStatus,
            }));
        });

        and(/^存量讨论帖 "([^"]+)" 没有 discussionStatus 字段$/, (label: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({ _id: label }));
        });

        and(/^讨论帖 "([^"]+)" 的 discussionStatus 为 "([^"]+)"$/, (label: string, status: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({
                _id: label,
                discussionStatus: status as DiscussionStatus,
            }));
        });

        when(/^使用 discussionStatus "([^"]+)" 查询讨论分区帖子$/, async (status: string) => {
            const result = await getPostList({
                tagName: DISCUSSION_TAG_NAME,
                discussionStatus: status as DiscussionStatus,
                pageSize: 100,
            });
            queryResults = result.posts;
        });

        then(/^查询结果包含 "([^"]+)" 和 "([^"]+)"$/, (first: string, second: string) => {
            const ids = queryResults.map(post => post._id);
            expect(ids).toContain(first);
            expect(ids).toContain(second);
        });

        and(/^查询结果不包含 "([^"]+)"$/, (label: string) => {
            expect(queryResults.map(post => post._id)).not.toContain(label);
        });

        when(/^使用 discussionStatus "([^"]+)" 查询讨论分区帖子$/, async (status: string) => {
            const result = await getPostList({
                tagName: DISCUSSION_TAG_NAME,
                discussionStatus: status as DiscussionStatus,
                pageSize: 100,
            });
            queryResults = result.posts;
        });

        then(/^查询结果只包含 "([^"]+)"$/, (label: string) => {
            expect(queryResults.map(post => post._id)).toEqual([label]);
        });
    });

    test('首页讨论分区计数只统计开放中的讨论', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^标签 "([^"]+)" 存在$/, (tagName: string) => {
            seedTag(DISCUSSION_TAG_ID, tagName);
        });

        and(/^讨论分区共有 3 篇帖子，其中 2 篇已关闭$/, () => {
            seed(COLLECTION_NAMES.forum_posts, makePost({ _id: 'postOpen', discussionStatus: 'open' }));
            seed(COLLECTION_NAMES.forum_posts, makePost({ _id: 'postClosed1', discussionStatus: 'closed' }));
            seed(COLLECTION_NAMES.forum_posts, makePost({ _id: 'postClosed2', discussionStatus: 'closed' }));
        });

        when(/^获取全部分区标签计数$/, async () => {
            allTags = await getAllTags();
        });

        then(/^讨论分区的 postCount 为 1$/, () => {
            const tag = allTags.find(item => item.name === DISCUSSION_TAG_NAME);
            expect(tag).toBeDefined();
            expect(tag?.postCount).toBe(1);
        });

        and(/^统计讨论分区计数的查询条件包含 discussionStatus 为 neq\('closed'\)$/, () => {
            const filter = recordedFilters.find(item => item.tagId === DISCUSSION_TAG_ID);
            expect(filter).toBeDefined();
            expect(filter?.discussionStatus).toEqual({ __neq: 'closed' });
        });
    });

    test('讨论状态通知的文案与图标不为空', ({ given, when, then, and }) => {
        registerBackground(given);
        given(/^通知类型 "([^"]+)" 与 "([^"]+)" 已注册$/, (openType: string, closedType: string) => {
            expect(openType).toBe('discussion_status_open');
            expect(closedType).toBe('discussion_status_closed');
        });

        when(/^渲染类型为 "([^"]+)" 的通知$/, (type: string) => {
            notificationText = getNotificationTypeText(type as ForumNotification['type'], 'admin');
        });

        then(/^通知文案包含来源用户名且不为空$/, () => {
            expect(notificationText.length).toBeGreaterThan(0);
            expect(notificationText).toContain('admin');
            setLanguage('en');
            const enText = t(ForumLanguageKey.NotificationType_discussion_status_closed, 'admin');
            expect(enText.length).toBeGreaterThan(0);
            expect(enText).toContain('admin');
            setLanguage('zh');
        });

        and(/^类型为 "([^"]+)" 的通知图标不为空$/, (type: string) => {
            const icon = getNotificationIcon(type as ForumNotification['type']);
            const { container } = render(<>{icon}</>);
            const expectedClass = type === 'discussion_status_closed'
                ? '.anticon-check-circle'
                : '.anticon-clock-circle';
            expect(container.querySelector(expectedClass)).not.toBeNull();
        });
    });

    test('讨论帖改到非讨论分区时不写入讨论状态', ({ given, and, when, then }) => {
        registerBackground(given);
        given(/^用户 "([^"]+)" 已登录$/, (username: string) => {
            seedUser(username);
        });
        and(/^标签 "([^"]+)" 存在$/, (name: string) => {
            seedTag(name === DISCUSSION_TAG_NAME ? DISCUSSION_TAG_ID : GUIDE_TAG_ID, name);
        });
        and(/^讨论帖 "([^"]+)" 存在，作者是 "([^"]+)"，discussionStatus 为 "([^"]+)"$/, (label: string, author: string, status: string) => {
            seed(COLLECTION_NAMES.forum_posts, makePost({
                _id: label,
                title: label,
                authorName: author,
                discussionStatus: status as DiscussionStatus,
            }));
        });
        when(/^用户 "([^"]+)" 把帖子 "([^"]+)" 编辑到标签 "([^"]+)" 并携带 discussionStatus "([^"]+)"$/, async (username: string, label: string, tagName: string, status: string) => {
            const tagId = tagName === DISCUSSION_TAG_NAME ? DISCUSSION_TAG_ID : GUIDE_TAG_ID;
            await updatePost(label, { tagId, discussionStatus: status as DiscussionStatus }, username);
        });
        then(/^帖子 "([^"]+)" 的 tagName 为 "([^"]+)"$/, (label: string, expected: string) => {
            expect(getRow(COLLECTION_NAMES.forum_posts, label)?.tagName).toBe(expected);
        });
        and(/^帖子 "([^"]+)" 的 discussionStatus 仍为 "([^"]+)"$/, (label: string, expected: string) => {
            expect(getRow(COLLECTION_NAMES.forum_posts, label)?.discussionStatus).toBe(expected);
        });
    });

    test('非讨论帖的编辑页不渲染讨论状态控件', ({ given, when, then }) => {
        registerBackground(given);
        when(/^以标签 "([^"]+)" 和 showDiscussionStatus "([^"]+)" 渲染论坛编辑器$/, (tagName: string, flag: string) => {
            editorContainer = renderEditor(flag === 'true', tagName).container;
        });
        then(/^论坛编辑器不渲染讨论状态控件$/, () => {
            expect(editorContainer?.querySelector('.forum-editor-discussion-status')).toBeNull();
        });
    });

    test('讨论帖的编辑页渲染讨论状态控件', ({ given, when, then }) => {
        registerBackground(given);
        when(/^以标签 "([^"]+)" 和 showDiscussionStatus "([^"]+)" 渲染论坛编辑器$/, (tagName: string, flag: string) => {
            editorContainer = renderEditor(flag === 'true', tagName).container;
        });
        then(/^论坛编辑器渲染讨论状态控件$/, () => {
            expect(editorContainer?.querySelector('.forum-editor-discussion-status')).not.toBeNull();
        });
    });
});
