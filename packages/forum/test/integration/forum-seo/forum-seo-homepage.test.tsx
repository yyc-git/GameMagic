/**
 * Integration tests: Forum Homepage SEO
 *
 * Tests for document title, meta description, OG tags, JSON-LD WebSite schema
 * Covers: forum-seo-homepage.feature
 */
import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { ConfigProvider, theme } from 'antd';
import { List } from 'immutable';
import { createTestStore } from '../../helpers/renderWithProviders';
import { setLanguage } from '../../../src/i18n/useForumI18n';
import { HomePage } from '../../../src/pages/HomePage';

// ── Mock external dependencies ──

jest.mock('../../../src/api/forumService', () => ({
    getPostList: jest.fn().mockResolvedValue({ posts: [], total: 0 }),
    getPostById: jest.fn().mockResolvedValue(null),
    getCommentsByPost: jest.fn().mockResolvedValue({ comments: [] }),
    hasLiked: jest.fn().mockResolvedValue(false),
    incrementPostViewCount: jest.fn().mockResolvedValue(undefined),
    getAllTags: jest.fn().mockResolvedValue([]),
    searchPosts: jest.fn().mockResolvedValue({ posts: [], total: 0 }),
    withTimeout: jest.fn((p: Promise<any>) => p),
}));

// Mock backend and localforage used by authSlice

jest.mock('localforage', () => ({
    createInstance: jest.fn().mockReturnValue({
        getItem: jest.fn().mockResolvedValue(null),
        setItem: jest.fn().mockResolvedValue(undefined),
        removeItem: jest.fn().mockResolvedValue(undefined),
    }),
}));

// Mock @ant-design/x-markdown (used in PostCard)
jest.mock('@ant-design/x-markdown', () => ({
    XMarkdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// ── Test wrapper ──

function renderWithProviders(ui: React.ReactElement, initialRoute: string = '/') {
    const store = createTestStore({
        auth: { isLoggedIn: false, username: null, loading: false, error: null },
        forum: { tags: List(), tagsLoading: false, tagsError: null },
    });
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={[initialRoute]}>
                        {ui}
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );
}

// ── Tests ──

describe('Forum Homepage SEO', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        setLanguage('zh');
    });

    it('should have correct title and meta description in Chinese', async () => {
        renderWithProviders(<HomePage />);

        await waitFor(() => {
            expect(document.title).toBe('游戏魔法 论坛 — 玩家社区');
        });

        const desc = document.querySelector('meta[name="description"]');
        expect(desc?.getAttribute('content')).toBe('游戏魔法 玩家社区，讨论游戏攻略、分享作品、反馈问题。');
    });

    it('should have correct OG title, description, type, and site_name in Chinese', async () => {
        renderWithProviders(<HomePage />);

        await waitFor(() => {
            expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content'))
                .toBe('游戏魔法 论坛 — 玩家社区');
        });

        expect(document.querySelector('meta[property="og:description"]')?.getAttribute('content'))
            .toBe('游戏魔法 玩家社区，讨论游戏攻略、分享作品、反馈问题。');
        expect(document.querySelector('meta[property="og:type"]')?.getAttribute('content'))
            .toBe('website');
        expect(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content'))
            .toBe('游戏魔法 论坛');
    });

    it('should have correct title and meta description in English', async () => {
        setLanguage('en');
        renderWithProviders(<HomePage />);

        await waitFor(() => {
            expect(document.title).toBe('GameMagic Forum — Community');
        });

        const desc = document.querySelector('meta[name="description"]');
        expect(desc?.getAttribute('content')).toBe('GameMagic player community: discuss guides, share creations, report issues.');
    });

    it('should have OG locale set to en_US when language is English', async () => {
        setLanguage('en');
        renderWithProviders(<HomePage />);

        await waitFor(() => {
            expect(document.querySelector('meta[property="og:locale"]')?.getAttribute('content'))
                .toBe('en_US');
        });
    });

    it('should have JSON-LD WebSite schema on the homepage', async () => {
        renderWithProviders(<HomePage />);

        await waitFor(() => {
            const script = document.querySelector('script[type="application/ld+json"]');
            expect(script).not.toBeNull();
            expect(script?.textContent).toBeTruthy();
        });

        const script = document.querySelector('script[type="application/ld+json"]');
        const jsonLd = JSON.parse(script!.textContent!);
        expect(jsonLd['@type']).toBe('WebSite');
        expect(jsonLd.name).toBe('游戏魔法 论坛');
    });
});
