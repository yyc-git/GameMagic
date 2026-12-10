/**
 * B2 集成测试：论坛编辑帖时 contentLang 被 UI 语言覆盖
 *
 * Bug：PostEditPage.handleSubmit 提交时写 `contentLang: currentLang`（UI 语言），
 * 而 PostNewPage 写 `contentLang: translation?.contentLang ?? currentLang`（内容检测语言）。
 *
 * 完整触发路径：渲染 PostEditPage → 加载双语帖 → 在指定 UI 语言下提交 →
 * 断言 updatePost 收到的 contentLang 为内容检测语言（非 UI 语言）。
 *
 * 真实代码路径：PostEditPage 组件 + autoTranslate + detectLanguage 均为真实实现。
 * 仅 mock 外部依赖：cloudbase（callFunction 翻译）、forumService（捕获参数）、ForumEditor（ReactQuill）。
 */
import React from 'react';
import { render, fireEvent, waitFor, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ConfigProvider, App as AntApp, theme } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { List } from 'immutable';
import { PostEditPage } from '../../../src/pages/PostEditPage';
import { createTestStore } from '../../helpers/renderWithProviders';
import { setLanguage } from '../../../src/i18n/useForumI18n';
import type { ForumPost, ForumTag } from '../../../src/types';
import * as ForumServiceMock from '../../../src/api/forumService';

// ============================================================
// Mock cloudbase — 为真实 autoTranslate → translateText → getApp().callFunction 提供翻译结果
// ============================================================
const mockCallFunction = jest.fn();
jest.mock('../../../src/api/cloudbase', () => ({
    getApp: jest.fn(() => ({ callFunction: mockCallFunction })),
    ensureDB: jest.fn(),
    getCurrentUID: jest.fn().mockResolvedValue('uid-player1'),
}));

// ============================================================
// Mock backend + localforage — renderWithProviders → authSlice 依赖链
// （与 lang-toggle.test.tsx 一致的既有模式）
// ============================================================

jest.mock('localforage', () => ({
    createInstance: jest.fn().mockReturnValue({
        getItem: jest.fn().mockResolvedValue(null),
        setItem: jest.fn().mockResolvedValue(undefined),
        removeItem: jest.fn().mockResolvedValue(undefined),
    }),
}));

// ============================================================
// Mock forumService — 捕获 getPostById / updatePost 调用参数
// ============================================================
jest.mock('../../../src/api/forumService', () => {
    const mockTags = [
        { _id: '1', name: '讨论', color: '#61afef', description: '', sortOrder: 1, postCount: 0 },
    ];
    return {
        getPostById: jest.fn().mockResolvedValue(null),
        updatePost: jest.fn().mockResolvedValue({ updated: 1 }),
        createPost: jest.fn().mockResolvedValue({ _id: 'newPost123' }),
        getAllTags: jest.fn().mockResolvedValue(mockTags),
        getCommentsByPost: jest.fn().mockResolvedValue({ comments: [], total: 0 }),
        createComment: jest.fn().mockResolvedValue({ _id: 'newComment123' }),
        hasLiked: jest.fn().mockResolvedValue(false),
        incrementPostViewCount: jest.fn().mockResolvedValue(undefined),
        uploadImage: jest.fn().mockResolvedValue({ fileID: 'mock', tempURL: 'mock' }),
        getForumUser: jest.fn().mockResolvedValue(null),
        createForumUser: jest.fn().mockResolvedValue({}),
        ensureForumUser: jest.fn().mockResolvedValue({}),
        searchPosts: jest.fn().mockResolvedValue({ posts: [], total: 0 }),
    };
});

// ============================================================
// Mock ForumEditor（ReactQuill）为简单受控组件：
// title/content 输入接真实 onChange，保证 handleSubmit 走真实提交逻辑
// ============================================================
jest.mock('../../../src/components/editor/ForumEditor', () => {
    const ReactMod = require('react');
    return {
        ForumEditor: (props: {
            title?: string;
            content?: string;
            onTitleChange?: (v: string) => void;
            onContentChange?: (v: string) => void;
        }) => ReactMod.createElement(
            'div',
            { className: 'mock-forum-editor' },
            ReactMod.createElement('input', {
                'data-testid': 'forum-title',
                className: 'forum-editor-title',
                value: props.title,
                onChange: (e: { target: { value: string } }) => props.onTitleChange?.(e.target.value),
            }),
            ReactMod.createElement('textarea', {
                'data-testid': 'forum-content',
                className: 'forum-editor-content',
                value: props.content,
                onChange: (e: { target: { value: string } }) => props.onContentChange?.(e.target.value),
            }),
        ),
    };
});

// ============================================================
// 测试数据与工具
// ============================================================

const MOCK_TAGS: ForumTag[] = [
    { _id: '1', name: '讨论', color: '#61afef', description: '', sortOrder: 1, postCount: 0 },
];

function getUpdatePostMock(): jest.Mock {
    return ForumServiceMock.updatePost as unknown as jest.Mock;
}

function getGetPostByIdMock(): jest.Mock {
    return ForumServiceMock.getPostById as unknown as jest.Mock;
}

function scaffoldStore() {
    return createTestStore({
        auth: { isLoggedIn: true, username: 'player1', loading: false, error: null },
        forum: { tags: List(MOCK_TAGS), tagsLoading: false, tagsError: null },
    });
}

function mockPost(overrides: Partial<ForumPost> = {}): ForumPost {
    const defaults: ForumPost = {
        _id: 'post123',
        title: 'This is an English post',
        content: 'This is an English post',
        contentPreview: 'This is an English post',
        authorId: 'uid-player1',
        authorName: 'player1',
        tagId: '1',
        tagName: '讨论',
        isPinned: false,
        isEssence: false,
        bugStatus: null,
        qaStatus: null,
        suggestionStatus: null,
        helpStatus: null,
        contentType: 'markdown',
        viewCount: 0,
        commentCount: 0,
        likeCount: 0,
        imageIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lastReplyAt: Date.now(),
    };
    return { ...defaults, ...overrides };
}

/** 翻译成功：云函数对任意文本返回 `text (translated)` */
function setupTranslateSuccess() {
    mockCallFunction.mockImplementation((params: { data?: { text?: string } }) => {
        const text = params?.data?.text || '';
        return Promise.resolve({ result: { translatedText: text + ' (translated)' } });
    });
}

/** 翻译失败：云函数抛错（autoTranslate 内部 allSettled 吞掉，contentLang 仍来自 detectLanguage） */
function setupTranslateFailure() {
    mockCallFunction.mockRejectedValue(new Error('Translate service unavailable'));
}

/** 渲染 PostEditPage（/post/post123/edit），加载完成后返回 Save 按钮 */
async function renderEditPage(store: ReturnType<typeof createTestStore>) {
    render(
        <HelmetProvider>
            <AntApp>
                <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                    <Provider store={store}>
                        <MemoryRouter initialEntries={['/post/post123/edit']}>
                            <Routes>
                                <Route path="/post/:postId/edit" element={<PostEditPage />} />
                            </Routes>
                        </MemoryRouter>
                    </Provider>
                </ConfigProvider>
            </AntApp>
        </HelmetProvider>
    );
    let saveBtn: HTMLButtonElement;
    await waitFor(() => {
        // 必须每次重新查询：首次渲染是 loading 态，按钮在异步加载完成后才挂载
        const btn = document.querySelector('.post-edit-actions .ant-btn-primary') as HTMLButtonElement | null;
        expect(btn).toBeTruthy();
        saveBtn = btn as HTMLButtonElement;
    });
    await waitFor(() => expect(saveBtn.disabled).toBe(false));
    return saveBtn;
}

/** 点击 Save 并等待 updatePost 被调用，返回提交请求体（updatePost 的第 2 个参数） */
async function submitAndGetPayload(saveBtn: HTMLButtonElement): Promise<any> {
    fireEvent.click(saveBtn);
    const mock = getUpdatePostMock();
    await waitFor(() => expect(mock).toHaveBeenCalled());
    // mock.calls 是 any[][]，调用约定：updatePost(postId, req, username)
    return mock.mock.calls[0][1];
}

// ============================================================
// 测试场景（Changes Specs 核心场景）
// ============================================================

describe('PostEditPage 提交时 contentLang 保持内容语言（B2 bug 修复）', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        setupTranslateSuccess();
    });

    test('1. 中文 UI 编辑英文帖 → updatePost contentLang = en（不被 currentLang=zh 覆盖）', async () => {
        setLanguage('zh');
        const post = mockPost({
            title: 'This is an English post',
            content: 'This is an English post',
            contentLang: 'en',
            titleEn: '英文帖标题的中文翻译',
            contentEn: '英文帖内容的中文翻译',
        });
        getGetPostByIdMock().mockResolvedValue(post);

        const store = scaffoldStore();
        const saveBtn = await renderEditPage(store);
        const payload = await submitAndGetPayload(saveBtn);

        expect(payload.contentLang).toBe('en');
        expect(payload.contentLang).not.toBe('zh'); // 不再被 UI 语言覆盖
        expect(payload.content).toBe('This is an English post');
    });

    test('2. 英文 UI 编辑中文帖 → updatePost contentLang = zh（不被 currentLang=en 覆盖）', async () => {
        setLanguage('en');
        const post = mockPost({
            title: '这是一篇中文帖',
            content: '这是一篇中文帖',
            contentPreview: '这是一篇中文帖',
            contentLang: 'zh',
            titleEn: 'Chinese title translation',
            contentEn: 'This is a Chinese post',
        });
        getGetPostByIdMock().mockResolvedValue(post);

        const store = scaffoldStore();
        const saveBtn = await renderEditPage(store);
        const payload = await submitAndGetPayload(saveBtn);

        expect(payload.contentLang).toBe('zh');
        expect(payload.contentLang).not.toBe('en');
    });

    test('3. 翻译失败时 contentLang 仍来自内容检测（en），titleEn/contentEn 为 undefined', async () => {
        setLanguage('zh');
        setupTranslateFailure();
        const post = mockPost({
            title: 'This is an English post',
            content: 'This is an English post',
            contentLang: 'en',
            titleEn: '英文帖标题的中文翻译',
            contentEn: '英文帖内容的中文翻译',
        });
        getGetPostByIdMock().mockResolvedValue(post);

        const store = scaffoldStore();
        const saveBtn = await renderEditPage(store);
        const payload = await submitAndGetPayload(saveBtn);

        // detectLanguage 纯同步，不依赖翻译服务 → contentLang = 内容检测语言 'en'
        expect(payload.contentLang).toBe('en');
        expect(payload.titleEn).toBeUndefined();
        expect(payload.contentEn).toBeUndefined();
    });

    test('4. 手动编辑 titleEn/contentEn → contentLang 仍为内容语言 en（resolveEnField 逻辑不变）', async () => {
        setLanguage('zh');
        const post = mockPost({
            title: 'This is an English post',
            content: 'This is an English post',
            contentLang: 'en',
            titleEn: '已有英文标题翻译',
            contentEn: '已有英文内容翻译',
        });
        getGetPostByIdMock().mockResolvedValue(post);

        const store = scaffoldStore();
        const saveBtn = await renderEditPage(store);

        // 展开 English Translation 面板并手动编辑双语字段
        fireEvent.click(screen.getByText('English Translation'));
        const titleEnInput = document.querySelector('input[placeholder="English title"]') as HTMLInputElement;
        const contentEnInput = document.querySelector('textarea[placeholder="English content"]') as HTMLTextAreaElement;
        await waitFor(() => expect(titleEnInput).toBeTruthy());
        await waitFor(() => expect(contentEnInput).toBeTruthy());
        fireEvent.change(titleEnInput, { target: { value: '用户手动英文标题' } });
        fireEvent.change(contentEnInput, { target: { value: '用户手动英文内容' } });

        const payload = await submitAndGetPayload(saveBtn);

        expect(payload.contentLang).toBe('en'); // 手动编辑不覆盖 contentLang
        expect(payload.titleEn).toBe('用户手动英文标题');
        expect(payload.contentEn).toBe('用户手动英文内容');
    });

    test('5. 编辑时内容语言变化 → contentLang 跟随重新检测（zh）', async () => {
        // 英文 UI（currentLang=en）编辑英文帖，把内容改写为中文 → contentLang 应为 zh
        setLanguage('en');
        const post = mockPost({
            title: 'This is an English post',
            content: 'This is an English post',
            contentLang: 'en',
            titleEn: '英文帖标题的中文翻译',
            contentEn: '英文帖内容的中文翻译',
        });
        getGetPostByIdMock().mockResolvedValue(post);

        const store = scaffoldStore();
        const saveBtn = await renderEditPage(store);

        const contentTextarea = document.querySelector('textarea[data-testid="forum-content"]') as HTMLTextAreaElement;
        fireEvent.change(contentTextarea, { target: { value: '现在这是一篇中文帖' } });

        const payload = await submitAndGetPayload(saveBtn);

        expect(payload.contentLang).toBe('zh');
        expect(payload.contentLang).not.toBe('en');
        expect(payload.content).toBe('现在这是一篇中文帖');
    });
});
