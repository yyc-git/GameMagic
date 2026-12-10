/**
 * Integration tests: Tag Page SEO
 *
 * Tests for document title, meta description, OG tags on tag listing pages
 * Covers: forum-seo-tag-page.feature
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
import { TagPostsPage } from '../../../src/pages/TagPostsPage';

// ── Mock external dependencies ──

jest.mock('../../../src/api/forumService', () => ({
    getPostList: jest.fn().mockResolvedValue({ posts: [], total: 0 }),
    getPostById: jest.fn().mockResolvedValue(null),
    getCommentsByPost: jest.fn().mockResolvedValue({ comments: [] }),
    hasLiked: jest.fn().mockResolvedValue(false),
    getAllTags: jest.fn().mockResolvedValue([]),
    searchPosts: jest.fn().mockResolvedValue({ posts: [], total: 0 }),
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

function renderTagPage(tagName: string) {
    const store = createTestStore({
        auth: { isLoggedIn: false, username: null, loading: false, error: null },
        forum: {
            tags: List([{
                _id: 'tag-1',
                name: 'discussion',
                color: '#61afef',
                description: '游戏讨论',
                sortOrder: 1,
                postCount: 10,
            }]),
            tagsLoading: false,
            tagsError: null,
        },
    });
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={[`/tag/${encodeURIComponent(tagName)}`]}>
                        <Routes>
                            <Route path="/tag/:tagName" element={<TagPostsPage />} />
                        </Routes>
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );
}

// ── Tests ──

describe('Tag Page SEO', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        setLanguage('zh');
    });

    it('should have title including tag name in Chinese', async () => {
        renderTagPage('攻略');

        await waitFor(() => {
            expect(document.title).toBe('攻略 — 游戏魔法 论坛');
        });

        const desc = document.querySelector('meta[name="description"]');
        expect(desc?.getAttribute('content')).toContain('攻略');

        expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content'))
            .toBe('攻略 — 游戏魔法 论坛');
    });

    it('should have correct title in English', async () => {
        setLanguage('en');
        renderTagPage('攻略');

        await waitFor(() => {
            expect(document.title).toBe('Guides — GameMagic Forum');
        });

        const desc = document.querySelector('meta[name="description"]');
        expect(desc?.getAttribute('content')).toContain('Guides');
    });

    it('should have correct title for "讨论" tag', async () => {
        renderTagPage('讨论');

        await waitFor(() => {
            expect(document.title).toBe('讨论 — 游戏魔法 论坛');
        });
    });

    it('should have correct title for "bug" tag', async () => {
        renderTagPage('bug');

        await waitFor(() => {
            expect(document.title).toBe('bug — 游戏魔法 论坛');
        });
    });
});
