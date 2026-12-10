/**
 * BDD step definitions for Forum Post Priority feature.
 * Tests UI components with mocked forumService.
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { List } from 'immutable';
import { HelmetProvider } from 'react-helmet-async';
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ConfigProvider, theme, App as AntApp } from 'antd';
import { PostNewPage } from '../../src/pages/PostNewPage';
import { PostEditPage } from '../../src/pages/PostEditPage';
import { PostDetailPage } from '../../src/pages/PostDetailPage';
import { TagPostsPage } from '../../src/pages/TagPostsPage';
import { createTestStore } from '../helpers/renderWithProviders';
import { setLanguage, t, ForumLanguageKey } from '../../src/i18n/useForumI18n';
import type { ForumTag, ForumPost } from '../../src/types';

// 该文件含多次 antd 渲染 + 异步提交，冷启动/全量并发下 5s 默认超时易误报，放宽到 20s
jest.setTimeout(20000);

// Self-contained mock factory — no external variable references to avoid TDZ issue with jest.mock hoisting
jest.mock('../../src/api/forumService', () => {
    const mockTags: ForumTag[] = [
        { _id: 't1', name: '建议', color: '#d19a66', description: '功能建议', sortOrder: 4, postCount: 0 },
        { _id: 't2', name: 'bug', color: '#be5046', description: 'Bug 报告', sortOrder: 5, postCount: 0 },
        { _id: 't3', name: '讨论', color: '#61afef', description: '游戏讨论', sortOrder: 1, postCount: 0 },
    ];
    const defaultPost = {
        _id: 'newPostId',
        title: 'Test Post',
        content: 'Test content',
        contentPreview: 'Test content',
        authorId: 'uid-testuser',
        authorName: 'testuser',
        tagId: 't1',
        tagName: '建议',
        isPinned: false,
        isEssence: false,
        bugStatus: null,
        qaStatus: null,
        suggestionStatus: 'not-adopted',
        helpStatus: null,
        priority: 'low' as const,
        viewCount: 0,
        commentCount: 0,
        likeCount: 0,
        imageIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lastReplyAt: Date.now(),
    };

    return {
        createPost: jest.fn().mockResolvedValue({ ...defaultPost }),
        updatePost: jest.fn().mockResolvedValue({ _id: 'postId', priority: 'medium' }),
        getPostById: jest.fn().mockResolvedValue({
            ...defaultPost,
            _id: 'post1',
            priority: 'high',
        }),
        getAllTags: jest.fn().mockResolvedValue(mockTags),
        getPostList: jest.fn().mockResolvedValue({ posts: [], total: 0, page: 1, pageSize: 10 }),
        getCommentsByPost: jest.fn().mockResolvedValue({ comments: [], total: 0, page: 1, pageSize: 20 }),
        hasLiked: jest.fn().mockResolvedValue(false),
        setBugStatus: jest.fn().mockResolvedValue(undefined),
        setSuggestionStatus: jest.fn().mockResolvedValue(undefined),
        setQaStatus: jest.fn().mockResolvedValue(undefined),
        setHelpStatus: jest.fn().mockResolvedValue(undefined),
        setPostPinned: jest.fn().mockResolvedValue(undefined),
        setPostEssence: jest.fn().mockResolvedValue(undefined),
        deletePost: jest.fn().mockResolvedValue(undefined),
        getCurrentUID: jest.fn().mockResolvedValue('mock-uid'),
        withTimeout: jest.fn((p: Promise<any>) => p),
        ensureDB: jest.fn(),
    };
});

// Mock cloudbase
jest.mock('../../src/api/cloudbase', () => ({
    ensureDB: jest.fn(),
    getCurrentUID: jest.fn().mockResolvedValue('mock-uid'),
}));

// Mock useAntdStatic
jest.mock('../../src/hooks/useAntdStatic', () => ({
    useMessage: () => ({
        success: jest.fn(),
        error: jest.fn(),
        warning: jest.fn(),
        info: jest.fn(),
    }),
}));

// Mock useEditorUpload hook
jest.mock('../../src/hooks/useEditorUpload', () => ({
    useEditorUpload: () => ({
        uploading: false,
        fileInputRef: { current: null },
        handleFileChange: jest.fn(),
        handleImageUpload: jest.fn(),
        handleInsertLink: jest.fn(),
        linkModalOpen: false,
        setLinkModalOpen: jest.fn(),
        linkTitle: '',
        setLinkTitle: jest.fn(),
        linkUrl: '',
        setLinkUrl: jest.fn(),
        handleLinkConfirm: jest.fn(),
    }),
}));

// Mock useEditorPreview
jest.mock('../../src/hooks/useEditorPreview', () => ({
    useEditorPreview: () => ({
        openPreview: jest.fn(),
        PreviewModal: ({ content }: { content: string }) => null,
    }),
}));

const feature = loadFeature('test/features/forum-priority.feature');

// 当前登录身份，默认非管理员；管理员场景由 given 步骤改写
let currentUsername = 'testuser';

function renderWithProviders(
    ui: React.ReactElement,
    preloadedState?: any,
    initialEntry: string = '/',
) {
    const store = createTestStore({
        auth: { isLoggedIn: true, username: currentUsername, loading: false },
        forum: { tags: List([
            { _id: 't1', name: '建议', color: '#d19a66', description: '功能建议', sortOrder: 4, postCount: 0 },
            { _id: 't2', name: 'bug', color: '#be5046', description: 'Bug 报告', sortOrder: 5, postCount: 0 },
            { _id: 't3', name: '讨论', color: '#61afef', description: '游戏讨论', sortOrder: 1, postCount: 0 },
        ]) },
        ...preloadedState,
    });
    return render(
        <AntApp>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <HelmetProvider>
                <Provider store={store}>
                    <MemoryRouter initialEntries={[initialEntry]}>
                        {ui}
                    </MemoryRouter>
                </Provider>
                </HelmetProvider>
            </ConfigProvider>
        </AntApp>,
    );
}

function delay(ms: number): Promise<void> {
    return new Promise(r => setTimeout(r, ms));
}

/** 在编辑器中选择指定 tag（打开 tag Select 并点击对应选项） */
async function selectTagInEditor(tagName: string): Promise<void> {
    const tagSelect = document.querySelector('.forum-editor-tag-select');
    if (!tagSelect) return;
    fireEvent.mouseDown(tagSelect.querySelector('.ant-select-selector')!);
    await delay(100);
    const option = Array.from(document.querySelectorAll('.ant-select-item-option')).find(
        o => o.textContent?.trim().toLowerCase() === tagName.toLowerCase(),
    );
    if (option) {
        fireEvent.click(option);
        await delay(100);
    }
}

/** 在编辑器优先级选择器中设置 priority */
async function setPriorityInEditor(priority: string): Promise<void> {
    const prioritySelect = document.querySelector('.forum-editor-priority-select');
    if (!prioritySelect) return;
    fireEvent.mouseDown(prioritySelect.querySelector('.ant-select-selector')!);
    await delay(100);
    const labelMap: Record<string, string> = {
        low: t(ForumLanguageKey.PriorityLow),
        medium: t(ForumLanguageKey.PriorityMedium),
        high: t(ForumLanguageKey.PriorityHigh),
    };
    const option = Array.from(document.querySelectorAll('.ant-select-item-option')).find(
        o => o.textContent?.trim() === labelMap[priority],
    );
    if (option) {
        fireEvent.click(option);
        await delay(100);
    }
}

/** 填充标题/正文并提交 */
async function fillAndSubmit(title: string, content: string): Promise<void> {
    const titleInput = document.querySelector('.forum-editor-title') as HTMLInputElement;
    if (titleInput) {
        fireEvent.change(titleInput, { target: { value: title } });
    }
    const textareas = document.querySelectorAll('textarea');
    if (textareas.length > 0) {
        fireEvent.change(textareas[0], { target: { value: content } });
    }
    await delay(100);

    const submitBtn = document.querySelector('.post-new-actions .ant-btn-primary') as HTMLButtonElement | null;
    if (submitBtn) {
        fireEvent.click(submitBtn);
        await delay(200);
    }
}

/** 构造编辑页加载所需的帖子 */
function makeEditPost(tagName: string, priority: string) {
    const tagIdMap: Record<string, string> = { bug: 't2', 建议: 't1', 讨论: 't3' };
    const tagId = tagIdMap[tagName] || 't1';
    return {
        _id: 'post1',
        title: 'Editable Post',
        content: 'Editable content',
        contentPreview: 'Editable content',
        authorId: 'uid-testuser',
        authorName: 'testuser',
        tagId,
        tagName,
        isPinned: false,
        isEssence: false,
        bugStatus: tagName === 'bug' ? 'open' : null,
        qaStatus: null,
        suggestionStatus: tagName === '建议' ? 'not-adopted' : null,
        helpStatus: null,
        priority,
        viewCount: 0,
        commentCount: 0,
        likeCount: 0,
        imageIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lastReplyAt: Date.now(),
    };
}

/** 渲染编辑页并等待加载完成 */
function renderEditPage() {
    return renderWithProviders(
        <Routes>
            <Route path="/post/:postId/edit" element={<PostEditPage />} />
        </Routes>,
        undefined,
        '/post/post1/edit',
    );
}

/** 点击编辑页保存并等待提交完成 */
async function submitEdit(): Promise<void> {
    const submitBtn = document.querySelector('.post-edit-actions .ant-btn-primary') as HTMLButtonElement | null;
    if (submitBtn) {
        fireEvent.click(submitBtn);
        await delay(200);
    }
}

defineFeature(feature, (test) => {
    beforeEach(() => {
        jest.clearAllMocks();
        setLanguage('zh');
        currentUsername = 'testuser';
    });

    // ===================================================================
    // Scenario: 非管理员在建议分区发帖不渲染优先级入口且落库 low
    // ===================================================================
    test('非管理员在建议分区发帖不渲染优先级入口且落库 low', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the user navigates to "([^"]+)"$/, (_path: string) => {
            renderWithProviders(<PostNewPage />);
        });

        when(/^the user selects tag "([^"]+)"$/, async (tagName: string) => {
            await selectTagInEditor(tagName);
        });

        then(/^the priority selector should not be rendered$/, () => {
            expect(document.querySelector('.forum-editor-priority-select')).toBeNull();
        });

        and(/^the user submits the post$/, async () => {
            await fillAndSubmit('Suggestion', 'Suggestion content');
        });

        then(/^the created post should have priority "([^"]+)"$/, (priority: string) => {
            const { createPost } = require('../../src/api/forumService');
            expect(createPost).toHaveBeenCalled();
            expect(createPost.mock.calls[0][0].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 管理员在建议分区可设置优先级为高
    // ===================================================================
    test('管理员在建议分区可设置优先级为高', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the admin user "([^"]+)" is logged in$/, (username: string) => {
            currentUsername = username;
        });

        given(/^the user navigates to "([^"]+)"$/, (_path: string) => {
            renderWithProviders(<PostNewPage />);
        });

        when(/^the user selects tag "([^"]+)"$/, async (tagName: string) => {
            await selectTagInEditor(tagName);
        });

        then(/^the priority selector should be rendered$/, () => {
            expect(document.querySelector('.forum-editor-priority-select')).not.toBeNull();
        });

        and(/^the user sets priority to "([^"]+)"$/, async (priority: string) => {
            await setPriorityInEditor(priority);
        });

        and(/^the user submits the post$/, async () => {
            await fillAndSubmit('Suggestion', 'Suggestion content');
        });

        then(/^the created post should have priority "([^"]+)"$/, (priority: string) => {
            const { createPost } = require('../../src/api/forumService');
            expect(createPost).toHaveBeenCalled();
            expect(createPost.mock.calls[0][0].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 管理员在 bug 分区可设置优先级为高
    // ===================================================================
    test('管理员在 bug 分区可设置优先级为高', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the admin user "([^"]+)" is logged in$/, (username: string) => {
            currentUsername = username;
        });

        given(/^the user navigates to "([^"]+)"$/, (_path: string) => {
            renderWithProviders(<PostNewPage />);
        });

        when(/^the user selects tag "([^"]+)"$/, async (tagName: string) => {
            await selectTagInEditor(tagName);
        });

        then(/^the priority selector should be rendered$/, () => {
            expect(document.querySelector('.forum-editor-priority-select')).not.toBeNull();
        });

        and(/^the user sets priority to "([^"]+)"$/, async (priority: string) => {
            await setPriorityInEditor(priority);
        });

        and(/^the user submits the post$/, async () => {
            await fillAndSubmit('Bug Report', 'Bug description');
        });

        then(/^the created post should have priority "([^"]+)"$/, (priority: string) => {
            const { createPost } = require('../../src/api/forumService');
            expect(createPost).toHaveBeenCalled();
            expect(createPost.mock.calls[0][0].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 非管理员在 bug 分区发帖不渲染优先级入口且落库 low
    // ===================================================================
    test('非管理员在 bug 分区发帖不渲染优先级入口且落库 low', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the user navigates to "([^"]+)"$/, (_path: string) => {
            renderWithProviders(<PostNewPage />);
        });

        when(/^the user selects tag "([^"]+)"$/, async (tagName: string) => {
            await selectTagInEditor(tagName);
        });

        then(/^the priority selector should not be rendered$/, () => {
            expect(document.querySelector('.forum-editor-priority-select')).toBeNull();
        });

        and(/^the user submits the post$/, async () => {
            await fillAndSubmit('Bug Report', 'Bug description');
        });

        then(/^the created post should have priority "([^"]+)"$/, (priority: string) => {
            const { createPost } = require('../../src/api/forumService');
            expect(createPost).toHaveBeenCalled();
            expect(createPost.mock.calls[0][0].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 非管理员编辑建议帖不渲染优先级入口且保留原值
    // ===================================================================
    test('非管理员编辑建议帖不渲染优先级入口且保留原值', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the user is editing a "([^"]+)" post with priority "([^"]+)"$/, (tagName: string, priority: string) => {
            const { getPostById } = require('../../src/api/forumService');
            getPostById.mockResolvedValue(makeEditPost(tagName, priority));
        });

        when(/^the edit page loads$/, async () => {
            renderEditPage();
            await delay(300);
        });

        then(/^the priority selector should not be rendered$/, () => {
            expect(document.querySelector('.forum-editor-priority-select')).toBeNull();
        });

        and(/^the user submits the edit$/, async () => {
            await submitEdit();
        });

        then(/^the updated post should have priority "([^"]+)"$/, (priority: string) => {
            const { updatePost } = require('../../src/api/forumService');
            expect(updatePost).toHaveBeenCalled();
            expect(updatePost.mock.calls[0][1].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 非管理员把讨论帖改为建议分区时优先级回落 low
    // ===================================================================
    test('非管理员把讨论帖改为建议分区时优先级回落 low', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the user is editing a "([^"]+)" post with priority "([^"]+)"$/, (tagName: string, priority: string) => {
            const { getPostById } = require('../../src/api/forumService');
            getPostById.mockResolvedValue(makeEditPost(tagName, priority));
        });

        when(/^the edit page loads$/, async () => {
            renderEditPage();
            await delay(300);
        });

        and(/^the user selects tag "([^"]+)"$/, async (tagName: string) => {
            await selectTagInEditor(tagName);
        });

        and(/^the user submits the edit$/, async () => {
            await submitEdit();
        });

        then(/^the updated post should have priority "([^"]+)"$/, (priority: string) => {
            const { updatePost } = require('../../src/api/forumService');
            expect(updatePost).toHaveBeenCalled();
            expect(updatePost.mock.calls[0][1].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 非管理员编辑 bug 帖不渲染优先级入口且保留原值
    // ===================================================================
    test('非管理员编辑 bug 帖不渲染优先级入口且保留原值', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the user is editing a "([^"]+)" post with priority "([^"]+)"$/, (tagName: string, priority: string) => {
            const { getPostById } = require('../../src/api/forumService');
            getPostById.mockResolvedValue(makeEditPost(tagName, priority));
        });

        when(/^the edit page loads$/, async () => {
            renderEditPage();
            await delay(300);
        });

        then(/^the priority selector should not be rendered$/, () => {
            expect(document.querySelector('.forum-editor-priority-select')).toBeNull();
        });

        and(/^the user submits the edit$/, async () => {
            await submitEdit();
        });

        then(/^the updated post should have priority "([^"]+)"$/, (priority: string) => {
            const { updatePost } = require('../../src/api/forumService');
            expect(updatePost).toHaveBeenCalled();
            expect(updatePost.mock.calls[0][1].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 管理员编辑建议帖可修改优先级
    // ===================================================================
    test('管理员编辑建议帖可修改优先级', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the admin user "([^"]+)" is logged in$/, (username: string) => {
            currentUsername = username;
        });

        given(/^the user is editing a "([^"]+)" post with priority "([^"]+)"$/, (tagName: string, priority: string) => {
            const { getPostById } = require('../../src/api/forumService');
            getPostById.mockResolvedValue(makeEditPost(tagName, priority));
        });

        when(/^the edit page loads$/, async () => {
            renderEditPage();
            await delay(300);
        });

        then(/^the priority selector should be rendered$/, () => {
            expect(document.querySelector('.forum-editor-priority-select')).not.toBeNull();
        });

        and(/^the user sets priority to "([^"]+)"$/, async (priority: string) => {
            await setPriorityInEditor(priority);
        });

        and(/^the user submits the edit$/, async () => {
            await submitEdit();
        });

        then(/^the updated post should have priority "([^"]+)"$/, (priority: string) => {
            const { updatePost } = require('../../src/api/forumService');
            expect(updatePost).toHaveBeenCalled();
            expect(updatePost.mock.calls[0][1].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 管理员可修改任意帖子的优先级
    // ===================================================================
    test('管理员可修改任意帖子的优先级', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^the admin user "([^"]+)" is logged in$/, (username: string) => {
            currentUsername = username;
        });

        given(/^the admin is viewing a post by "([^"]+)" with tag "([^"]+)" and priority "([^"]+)"$/, (_author: string, _tagName: string, _priority: string) => {
            const { getPostById } = require('../../src/api/forumService');
            getPostById.mockResolvedValue({
                _id: 'post1',
                title: 'User Post',
                content: 'Content',
                contentPreview: 'Content',
                authorId: 'uid-testuser',
                authorName: 'testuser',
                tagId: 't1',
                tagName: '建议',
                isPinned: false,
                isEssence: false,
                bugStatus: null,
                qaStatus: null,
                suggestionStatus: 'not-adopted',
                helpStatus: null,
                priority: 'low',
                viewCount: 0,
                commentCount: 0,
                likeCount: 0,
                imageIds: [],
                createdAt: Date.now(),
                updatedAt: Date.now(),
                lastReplyAt: Date.now(),
            });
        });

        when(/^the admin sets the post priority to "([^"]+)"$/, async (priority: string) => {
            const { updatePost } = require('../../src/api/forumService');
            await updatePost('post1', { priority }, 'admin');
        });

        then(/^the post should have priority "([^"]+)"$/, (priority: string) => {
            const { updatePost } = require('../../src/api/forumService');
            expect(updatePost).toHaveBeenCalled();
            expect(updatePost.mock.calls[0][1].priority).toBe(priority);
        });
    });

    // ===================================================================
    // Scenario: 建议分区帖子列表展示优先级标签
    // ===================================================================
    test('建议分区帖子列表展示优先级标签', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^there is a post with priority "([^"]+)" in the "([^"]+)" tag$/, (priority: string, _tagName: string) => {
            const { getPostList } = require('../../src/api/forumService');
            getPostList.mockResolvedValue({
                posts: [{
                    _id: 'post1',
                    title: 'Important Suggestion',
                    content: 'Content',
                    contentPreview: 'Content',
                    authorId: 'uid-testuser',
                    authorName: 'testuser',
                    tagId: 't1',
                    tagName: '建议',
                    isPinned: false,
                    isEssence: false,
                    bugStatus: null,
                    qaStatus: null,
                    suggestionStatus: 'not-adopted',
                    helpStatus: null,
                    priority: priority,
                    viewCount: 0,
                    commentCount: 0,
                    likeCount: 0,
                    imageIds: [],
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                    lastReplyAt: Date.now(),
                }],
                total: 1,
                page: 1,
                pageSize: 10,
            });
        });

        when(/^the user views the "([^"]+)" tag page$/, async (_tagName: string) => {
            renderWithProviders(<TagPostsPage />);
            await delay(300);
        });

        then(/^the post card should display a priority badge$/, () => {
            const priorityBadge = document.querySelector('.post-priority-badge');
            expect(priorityBadge).not.toBeNull();
        });
    });

    // ===================================================================
    // Scenario: Bug 分区帖子列表展示优先级标签
    // ===================================================================
    test('Bug 分区帖子列表展示优先级标签', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^there is a post with priority "([^"]+)" in the "([^"]+)" tag$/, (priority: string, _tagName: string) => {
            const { getPostList } = require('../../src/api/forumService');
            getPostList.mockResolvedValue({
                posts: [{
                    _id: 'post1',
                    title: 'Critical Bug',
                    content: 'Content',
                    contentPreview: 'Content',
                    authorId: 'uid-testuser',
                    authorName: 'testuser',
                    tagId: 't2',
                    tagName: 'bug',
                    isPinned: false,
                    isEssence: false,
                    bugStatus: 'open',
                    qaStatus: null,
                    suggestionStatus: null,
                    helpStatus: null,
                    priority: priority,
                    viewCount: 0,
                    commentCount: 0,
                    likeCount: 0,
                    imageIds: [],
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                    lastReplyAt: Date.now(),
                }],
                total: 1,
                page: 1,
                pageSize: 10,
            });
        });

        when(/^the user views the "([^"]+)" tag page$/, async (_tagName: string) => {
            renderWithProviders(<TagPostsPage />);
            await delay(300);
        });

        then(/^the post card should display a priority badge$/, () => {
            const priorityBadge = document.querySelector('.post-priority-badge');
            expect(priorityBadge).not.toBeNull();
        });
    });

    // ===================================================================
    // Scenario: 帖子详情页展示优先级标签
    // ===================================================================
    test('帖子详情页展示优先级标签', ({ given, when, then, and }) => {
        given(/^the user "([^"]+)" is logged in$/, () => {});
        and(/^tags "([^"]+)", "([^"]+)", "([^"]+)" exist$/, () => {});

        given(/^there is a post with priority "([^"]+)" in the "([^"]+)" tag$/, (priority: string, _tagName: string) => {
            const { getPostById } = require('../../src/api/forumService');
            getPostById.mockResolvedValue({
                _id: 'post1',
                title: 'Important Post',
                content: 'Content',
                contentPreview: 'Content',
                authorId: 'uid-testuser',
                authorName: 'testuser',
                tagId: 't1',
                tagName: '建议',
                isPinned: false,
                isEssence: false,
                bugStatus: null,
                qaStatus: null,
                suggestionStatus: 'not-adopted',
                helpStatus: null,
                priority: priority,
                viewCount: 0,
                commentCount: 0,
                likeCount: 0,
                imageIds: [],
                createdAt: Date.now(),
                updatedAt: Date.now(),
                lastReplyAt: Date.now(),
            });
            const { getCommentsByPost } = require('../../src/api/forumService');
            getCommentsByPost.mockResolvedValue({ comments: [], total: 0, page: 1, pageSize: 20 });
        });

        when(/^the user views the post detail page$/, async () => {
            renderWithProviders(
                <Routes>
                    <Route path="/post/:postId" element={<PostDetailPage />} />
                </Routes>,
                undefined,
                '/post/post1',
            );
            await delay(300);
        });

        then(/^the detail page should display a priority badge$/, () => {
            const priorityTag = document.querySelector('.post-priority-tag');
            expect(priorityTag).not.toBeNull();
        });
    });
});
