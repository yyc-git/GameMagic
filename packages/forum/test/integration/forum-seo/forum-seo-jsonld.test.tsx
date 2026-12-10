/**
 * Integration tests: JSON-LD Structured Data SEO
 *
 * Tests for JSON-LD schemas: DiscussionForumPosting on post detail, WebSite on homepage
 * Covers: forum-seo-jsonld.feature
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
import { ForumLayout } from '../../../src/components/layout/ForumLayout';
import type { ForumPost } from '../../../src/types';

// ── Mock post data ──

const mockPost: ForumPost = {
    _id: 'post-jsonld-01',
    title: '新手攻略：如何开始',
    content: '这是一篇写给新手的攻略指南，包含详细的步骤和技巧。',
    contentPreview: '这是一篇写给新手的攻略指南',
    authorId: '',
    authorName: '老玩家',
    qaStatus: null,
    tagId: 'tag-1',
    tagName: '攻略',
    isPinned: false,
    isEssence: false,
    bugStatus: null,
    viewCount: 1500,
    commentCount: 32,
    likeCount: 18,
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
    withTimeout: jest.fn((p: Promise<any>) => p),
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

// ── Test helpers ──

function renderPostDetail(postId: string = 'post-jsonld-01') {
    const store = createTestStore({
        auth: { isLoggedIn: false, username: null, loading: false, error: null },
        forum: { tags: List(), tagsLoading: false, tagsError: null },
    });
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={[`/post/${postId}`]}>
                        <Routes>
                            <Route path="/post/:postId" element={<PostDetailPage />} />
                        </Routes>
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );
}

function renderLayout() {
    const store = createTestStore({
        auth: { isLoggedIn: false, username: null, loading: false, error: null },
        forum: { tags: List(), tagsLoading: false, tagsError: null },
    });
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={['/login']}>
                        <Routes>
                            <Route path="/login" element={<div>Login Page</div>} />
                        </Routes>
                        <ForumLayout />
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );
}

// ── Tests ──

describe('JSON-LD Structured Data', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        setLanguage('zh');
        (jest.requireMock('../../../src/api/forumService') as any).getPostById
            .mockResolvedValue(mockPost);
    });

    it('should render DiscussionForumPosting JSON-LD on post detail page', async () => {
        renderPostDetail('post-jsonld-01');

        await waitFor(() => {
            expect(document.title).toBe('新手攻略：如何开始 — 游戏魔法 论坛');
        });

        const script = document.querySelector('script[type="application/ld+json"]');
        expect(script).not.toBeNull();
        expect(script?.textContent).toBeTruthy();

        const jsonLd = JSON.parse(script!.textContent!);
        expect(jsonLd['@context']).toBe('https://schema.org');
        expect(jsonLd['@type']).toBe('DiscussionForumPosting');
        expect(jsonLd.headline).toBe('新手攻略：如何开始');
        expect(jsonLd.author['@type']).toBe('Person');
        expect(jsonLd.author.name).toBe('老玩家');
        expect(jsonLd.datePublished).toBe('2025-12-01T00:00:00.000Z');
        expect(jsonLd.dateModified).toBe('2025-12-05T00:00:00.000Z');
    });

    it('should include interaction statistics in JSON-LD', async () => {
        renderPostDetail('post-jsonld-01');

        await waitFor(() => {
            const script = document.querySelector('script[type="application/ld+json"]');
            expect(script).not.toBeNull();
        });

        const script = document.querySelector('script[type="application/ld+json"]');
        const jsonLd = JSON.parse(script!.textContent!);
        const stats = jsonLd.interactionStatistic;
        expect(stats).toBeDefined();
        expect(Array.isArray(stats)).toBe(true);

        const commentStat = stats.find((s: any) => s['@type'] === 'InteractionCounter' && s.interactionType === 'https://schema.org/CommentAction');
        expect(commentStat).toBeDefined();
        expect(commentStat.userInteractionCount).toBe(32);

        const likeStat = stats.find((s: any) => s['@type'] === 'InteractionCounter' && s.interactionType === 'https://schema.org/LikeAction');
        expect(likeStat).toBeDefined();
        expect(likeStat.userInteractionCount).toBe(18);
    });

    it('should not render JSON-LD on login page', async () => {
        renderLayout();

        // Wait a bit to let any Helmet updates process
        await new Promise((r) => setTimeout(r, 100));

        const scripts = document.querySelectorAll('script[type="application/ld+json"]');
        // There should be no JSON-LD on the login page route
        expect(scripts.length).toBe(0);
    });

    it('should produce valid JSON in JSON-LD', async () => {
        renderPostDetail('post-jsonld-01');

        await waitFor(() => {
            const script = document.querySelector('script[type="application/ld+json"]');
            expect(script).not.toBeNull();
            expect(script?.textContent).toBeTruthy();
        });

        const script = document.querySelector('script[type="application/ld+json"]');
        // Verify it parses without error
        expect(() => JSON.parse(script!.textContent!)).not.toThrow();
        const jsonLd = JSON.parse(script!.textContent!);
        expect(jsonLd['@type']).toBeDefined();
        expect(jsonLd['@context']).toBe('https://schema.org');
    });
});
