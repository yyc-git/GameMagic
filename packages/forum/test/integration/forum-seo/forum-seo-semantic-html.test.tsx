/**
 * Integration tests: Semantic HTML Structure
 *
 * Tests for article, h1, section, main, aside, form semantic elements
 * Covers: forum-seo-semantic-html.feature
 */
import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ConfigProvider, theme } from 'antd';
import { List } from 'immutable';
import { createTestStore } from '../../helpers/renderWithProviders';
import { setLanguage } from '../../../src/i18n/useForumI18n';
import { PostDetailPage } from '../../../src/pages/PostDetailPage';
import { PostNewPage } from '../../../src/pages/PostNewPage';
import { PostEditPage } from '../../../src/pages/PostEditPage';
import { ForumLayout } from '../../../src/components/layout/ForumLayout';
import { Sidebar } from '../../../src/components/layout/Sidebar';
import type { ForumPost } from '../../../src/types';

// ── Mock post data ──

const mockPost: ForumPost = {
    _id: 'post-sem-01',
    title: '新手攻略：如何开始',
    content: '这是一篇写给新手的攻略指南。',
    contentPreview: '这是一篇写给新手的攻略指南',
    authorId: '',
    authorName: '老玩家',
    qaStatus: null,
    tagId: 'tag-1',
    tagName: '攻略',
    isPinned: false,
    isEssence: false,
    bugStatus: null,
    viewCount: 100,
    commentCount: 5,
    likeCount: 3,
    imageIds: [],
    createdAt: Date.parse('2025-12-01T00:00:00.000Z'),
    updatedAt: Date.parse('2025-12-05T00:00:00.000Z'),
    lastReplyAt: Date.parse('2025-12-05T00:00:00.000Z'),
};

// ── Mocks ──

jest.mock('../../../src/api/forumService', () => ({
    getPostById: jest.fn(),
    getCommentsByPost: jest.fn().mockResolvedValue({ comments: [] }),
    hasLiked: jest.fn().mockResolvedValue(false),
    incrementPostViewCount: jest.fn().mockResolvedValue(undefined),
    likePost: jest.fn().mockResolvedValue({ liked: false, likeCount: 0 }),
    deleteComment: jest.fn().mockResolvedValue(undefined),
    getPostList: jest.fn().mockResolvedValue({ posts: [], total: 0 }),
    getAllTags: jest.fn().mockResolvedValue([]),
    searchPosts: jest.fn().mockResolvedValue({ posts: [], total: 0 }),
    withTimeout: jest.fn((p: Promise<any>) => p),
    uploadFile_Forum: jest.fn().mockResolvedValue({ url: 'mock.jpg' }),
    deleteFile_Forum: jest.fn().mockResolvedValue(undefined),
    createPost: jest.fn().mockResolvedValue({ _id: 'new-post' }),
    updatePost: jest.fn().mockResolvedValue(undefined),
}));


jest.mock('localforage', () => ({
    createInstance: jest.fn().mockReturnValue({
        getItem: jest.fn().mockResolvedValue(null),
        setItem: jest.fn().mockResolvedValue(undefined),
        removeItem: jest.fn().mockResolvedValue(undefined),
    }),
}));

jest.mock('@ant-design/x-markdown', () => ({
    XMarkdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock('react-quill', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// Mock antd icons — add all icons used across components in the test
jest.mock('@ant-design/icons', () => {
    const MockIcon = () => <span />;
    MockIcon.displayName = 'AntdIcon';
    // All icons in the test component tree
    const icons: Record<string, () => React.JSX.Element> = {
        PlusOutlined: () => <span>+</span>,
        DeleteOutlined: () => <span>del</span>,
        EditOutlined: () => <span>edit</span>,
        EyeOutlined: () => <span>eye</span>,
        LikeOutlined: () => <span>like</span>,
        StarOutlined: () => <span>star</span>,
        MessageOutlined: () => <span>msg</span>,
        ShareAltOutlined: () => <span>share</span>,
        SendOutlined: () => <span>send</span>,
        ArrowLeftOutlined: () => <span>back</span>,
        HomeOutlined: () => <span>home</span>,
        TagsOutlined: () => <span>tags</span>,
        UserOutlined: () => <span>user</span>,
        SearchOutlined: () => <span>search</span>,
        GithubOutlined: () => <span>git</span>,
        // SimpleEditor icons
        PictureOutlined: () => <span>pic</span>,
        LinkOutlined: () => <span>link</span>,
        OrderedListOutlined: () => <span>ol</span>,
        UnorderedListOutlined: () => <span>ul</span>,
        // EmojiPicker icon
        SmileOutlined: () => <span>smile</span>,
        // PostDetailPage icons
        PushpinOutlined: () => <span>pin</span>,
        BugOutlined: () => <span>bug</span>,
        // Sidebar/Header icons
        TeamOutlined: () => <span>team</span>,
        SettingOutlined: () => <span>set</span>,
        LogoutOutlined: () => <span>logout</span>,
        LoginOutlined: () => <span>login</span>,
        NotificationOutlined: () => <span>notif</span>,
        BellOutlined: () => <span>bell</span>,
        // ForumLayout icons
        MenuOutlined: () => <span>menu</span>,
        CloseOutlined: () => <span>close</span>,
        // Header icons
        QuestionCircleOutlined: () => <span>help</span>,
        InfoCircleOutlined: () => <span>info</span>,
        // Default fallback — any unlisted icon works
    };
    // 任何未列出的 AntD 图标都回退为 MockIcon，避免新组件引入图标时整套用例崩掉。
    return new Proxy(icons, {
        get(target, prop: string) {
            if (prop in target) return (target as Record<string, unknown>)[prop];
            if (typeof prop === 'string' && /^[A-Z].*(Outlined|Filled)$/.test(prop)) return MockIcon;
            return (target as Record<string, unknown>)[prop];
        },
    });
});

// ── Test helpers ──

function renderPostDetail() {
    const store = createTestStore({
        auth: { isLoggedIn: true, username: 'testuser', loading: false, error: null },
        forum: { tags: List(), tagsLoading: false, tagsError: null },
    });
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={['/post/post-sem-01']}>
                        <Routes>
                            <Route path="/post/:postId" element={<PostDetailPage />} />
                        </Routes>
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );
}

function renderPostNew() {
    const store = createTestStore({
        auth: { isLoggedIn: true, username: 'testuser', loading: false, error: null },
        forum: {
            tags: List([{ _id: 'tag-1', name: '攻略', color: '#61afef', description: '', sortOrder: 1, postCount: 0 }]),
            tagsLoading: false,
            tagsError: null,
        },
    });
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={['/new']}>
                        <Routes>
                            <Route path="/new" element={<PostNewPage />} />
                        </Routes>
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );
}

function renderPostEdit() {
    // Username must match mockPost.authorName ('老玩家') so PostEditPage
    // doesn't call message.error() and redirect
    const store = createTestStore({
        auth: { isLoggedIn: true, username: '老玩家', loading: false, error: null },
        forum: {
            tags: List([{ _id: 'tag-1', name: '攻略', color: '#61afef', description: '', sortOrder: 1, postCount: 0 }]),
            tagsLoading: false,
            tagsError: null,
        },
    });
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={['/edit/post-sem-01']}>
                        <Routes>
                            <Route path="/edit/:postId" element={<PostEditPage />} />
                        </Routes>
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );
}

function renderForumLayout() {
    const store = createTestStore({
        auth: { isLoggedIn: true, username: 'testuser', loading: false, error: null },
        forum: {
            tags: List([{ _id: 'tag-1', name: '攻略', color: '#61afef', description: '', sortOrder: 1, postCount: 0 }]),
            tagsLoading: false,
            tagsError: null,
        },
    });
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={['/']}>
                        <Routes>
                            <Route path="/" element={<div>Home</div>} />
                        </Routes>
                        <ForumLayout />
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );
}

// ── Tests ──

describe('Semantic HTML Structure', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        // Clear document head from previous test's Helmet updates
        document.title = '';
        document.querySelectorAll('meta[data-rh]').forEach(el => el.remove());
        setLanguage('zh');
        (jest.requireMock('../../../src/api/forumService') as any).getPostById
            .mockResolvedValue(mockPost);
    });

    it('should use <article> element for post detail', async () => {
        const { container } = renderPostDetail();

        await waitFor(() => {
            expect(document.title).toBeTruthy();
        });

        const article = container.querySelector('article');
        expect(article).not.toBeNull();
    });

    it('should use <h1> for post title on detail page', async () => {
        const { container } = renderPostDetail();

        await waitFor(() => {
            expect(document.title).toBeTruthy();
        });

        const h1 = container.querySelector('article h1');
        expect(h1).not.toBeNull();
        expect(h1?.textContent).toContain('新手攻略：如何开始');
    });

    it('should use <section> for post content region', async () => {
        const { container } = renderPostDetail();

        await waitFor(() => {
            expect(document.title).toBeTruthy();
        });

        const section = container.querySelector('section');
        expect(section).not.toBeNull();
    });

    it('should use <main> element in ForumLayout', () => {
        const { container } = renderForumLayout();
        const main = container.querySelector('main');
        expect(main).not.toBeNull();
    });

    it('should use <aside> element for sidebar', () => {
        const store = createTestStore({
            auth: { isLoggedIn: false, username: '', loading: false, error: null },
            forum: { tags: List(), tagsLoading: false, tagsError: null },
        });
        const { container } = render(
            <HelmetProvider>
                <Provider store={store}>
                    <MemoryRouter>
                        <Sidebar />
                    </MemoryRouter>
                </Provider>
            </HelmetProvider>
        );
        const aside = container.querySelector('aside');
        expect(aside).not.toBeNull();
    });

    it('should have exactly one <h1> on post detail page', async () => {
        const { container } = renderPostDetail();

        await waitFor(() => {
            expect(document.title).toBeTruthy();
        });

        const h1s = container.querySelectorAll('h1');
        expect(h1s.length).toBe(1);
    });

    it('should use <form> element on post new page', async () => {
        const { container } = renderPostNew();

        // Wait for component to load
        await waitFor(() => {
            const form = container.querySelector('form');
            expect(form).not.toBeNull();
        });
    });

    it('should use <form> element on post edit page', async () => {
        const { container } = renderPostEdit();

        // Wait for component to load
        await waitFor(() => {
            // PostEditPage fetches the post first, then renders the form
            expect(container.querySelector('form')).not.toBeNull();
        });
    });
});
