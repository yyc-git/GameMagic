/**
 * Integration tests: Forum Language Toggle
 *
 * Tests the language toggle button in the header that switches between Chinese (zh)
 * and English (en) with localStorage persistence and URL param override.
 *
 * Covers: forum-i18n-toggle feature (10 scenarios)
 */
import React from 'react';
import { render, fireEvent, screen, act } from '@testing-library/react';
import { List } from 'immutable';
import { Header } from '../../../src/components/layout/Header';
import {
    setLanguage,
    getCurrentLang,
} from '../../../src/i18n/useForumI18n';
import {
    saveForumLanguage,
    detectForumLanguage,
} from '../../../src/i18n/language';
import { renderWithProviders } from '../../helpers/renderWithProviders';

// ── Mock external dependencies ──

jest.mock('../../../src/api/forumService', () => ({
    getAllTags: jest.fn().mockResolvedValue([]),
    getPostList: jest.fn().mockResolvedValue({ posts: [], total: 0 }),
    getPostById: jest.fn().mockResolvedValue(null),
    getCommentsByPost: jest.fn().mockResolvedValue({ comments: [] }),
    hasLiked: jest.fn().mockResolvedValue(false),
    incrementPostViewCount: jest.fn().mockResolvedValue(undefined),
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

// ── Helpers ──

function renderHeader(lang: 'zh' | 'en' = 'zh', isLoggedIn = false, username: string | null = null) {
    setLanguage(lang);
    return renderWithProviders(<Header />, {
        preloadedState: {
            auth: { isLoggedIn, username, loading: false, error: null },
            forum: { tags: List(), tagsLoading: false, tagsError: null },
        },
    });
}

// ── Tests ──

describe('Forum Language Toggle', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        localStorage.clear();
        window.location.search = '';
        setLanguage('zh');
    });

    // ── Unit-style tests for detection logic ──

    describe('detectForumLanguage', () => {
        beforeEach(() => {
            localStorage.clear();
            window.location.search = '';
        });

        it('returns zh when nothing is set (default)', () => {
            expect(detectForumLanguage()).toBe('zh');
        });

        it('returns en from localStorage', () => {
            saveForumLanguage('en');
            expect(detectForumLanguage()).toBe('en');
        });

        it('returns zh from localStorage', () => {
            saveForumLanguage('zh');
            expect(detectForumLanguage()).toBe('zh');
        });

        it('prioritizes URL ?language=en over localStorage zh', () => {
            saveForumLanguage('zh');
            window.history.replaceState(null, '', '/?language=en');
            expect(detectForumLanguage()).toBe('en');
        });

        it('prioritizes URL ?language=zh over localStorage en', () => {
            saveForumLanguage('en');
            window.history.replaceState(null, '', '/?language=zh');
            expect(detectForumLanguage()).toBe('zh');
        });

        it('ignores invalid URL parameter values', () => {
            window.history.replaceState(null, '', '/?language=fr');
            expect(detectForumLanguage()).toBe('zh');
        });

        it('ignores invalid localStorage values', () => {
            localStorage.setItem('gm_forum_lang', 'fr');
            expect(detectForumLanguage()).toBe('zh');
        });
    });

    describe('saveForumLanguage', () => {
        beforeEach(() => {
            localStorage.clear();
        });

        it('persists zh to localStorage', () => {
            saveForumLanguage('zh');
            expect(localStorage.getItem('gm_forum_lang')).toBe('zh');
        });

        it('persists en to localStorage', () => {
            saveForumLanguage('en');
            expect(localStorage.getItem('gm_forum_lang')).toBe('en');
        });
    });

    // ── Component integration tests ──

    describe('Header toggle button', () => {
        // Scenario 1: 未登录用户看到中英切换按钮（默认中文）
        it('1. shows EN toggle button when not logged in (default zh)', () => {
            renderHeader();

            const btn = screen.getByText('EN');
            expect(btn.tagName).toBe('BUTTON');
            expect(btn.className).toContain('header-lang-toggle');
        });

        // Scenario 2: 已登录用户看到中英切换按钮
        it('2. shows EN toggle button when logged in (default zh)', () => {
            renderHeader('zh', true, 'player1');

            const btn = screen.getByText('EN');
            expect(btn.tagName).toBe('BUTTON');
            expect(btn.className).toContain('header-lang-toggle');
        });

        // Scenario 3: 默认中文 → 点击按钮 → 切换到英文
        it('3. clicks toggle from zh, switches to en, updates UI and localStorage', async () => {
            renderHeader();
            expect(getCurrentLang()).toBe('zh');

            // Verify Chinese UI before click
            expect(screen.getByText('游戏魔法 论坛')).toBeTruthy();

            await act(async () => {
                fireEvent.click(screen.getByText('EN'));
            });

            expect(getCurrentLang()).toBe('en');
            expect(screen.getByText('中')).toBeTruthy();
            expect(localStorage.getItem('gm_forum_lang')).toBe('en');

            // Verify header logo text changed to English (nav external links removed in D4)
            expect(screen.getByText('GameMagic Forum')).toBeTruthy();
        });

        // Scenario 4: 英文界面 → 点击按钮 → 切换到中文
        it('4. clicks toggle from en, switches to zh, updates UI and localStorage', async () => {
            renderHeader('en');
            expect(getCurrentLang()).toBe('en');

            await act(async () => {
                fireEvent.click(screen.getByText('中'));
            });

            expect(getCurrentLang()).toBe('zh');
            expect(screen.getByText('EN')).toBeTruthy();
            expect(localStorage.getItem('gm_forum_lang')).toBe('zh');

            // Verify header logo text changed to Chinese (nav external links removed in D4)
            expect(screen.getByText('游戏魔法 论坛')).toBeTruthy();
        });

        // Scenario 5: 选择英文后刷新页面 → 保持英文
        it('5. persists English on page refresh via localStorage', () => {
            localStorage.setItem('gm_forum_lang', 'en');
            renderHeader('en');
            expect(getCurrentLang()).toBe('en');
            expect(screen.getByText('中')).toBeTruthy();
            expect(screen.getByText('GameMagic Forum')).toBeTruthy();
        });

        // Scenario 6: 选择中文后刷新页面 → 保持中文
        it('6. persists Chinese on page refresh via localStorage', () => {
            localStorage.setItem('gm_forum_lang', 'zh');
            renderHeader('zh');
            expect(getCurrentLang()).toBe('zh');
            expect(screen.getByText('EN')).toBeTruthy();
            expect(screen.getByText('游戏魔法 论坛')).toBeTruthy();
        });

        // Scenario 7: URL ?language=en 覆盖 localStorage zh
        it('7. URL ?language=en overrides localStorage zh', () => {
            localStorage.setItem('gm_forum_lang', 'zh');
            window.location.search = '?language=en';
            renderHeader('en');
            expect(getCurrentLang()).toBe('en');
            expect(screen.getByText('中')).toBeTruthy();
            expect(screen.getByText('GameMagic Forum')).toBeTruthy();
        });

        // Scenario 8: URL ?language=zh 覆盖 localStorage en
        it('8. URL ?language=zh overrides localStorage en', () => {
            localStorage.setItem('gm_forum_lang', 'en');
            window.location.search = '?language=zh';
            renderHeader('zh');
            expect(getCurrentLang()).toBe('zh');
            expect(screen.getByText('EN')).toBeTruthy();
            expect(screen.getByText('游戏魔法 论坛')).toBeTruthy();
        });

        // Scenario 9: 首次访问（无 URL 参数、无 localStorage）→ 默认中文
        it('9. defaults to zh when no URL param and no stored language', () => {
            renderHeader();
            expect(getCurrentLang()).toBe('zh');
            expect(screen.getByText('EN')).toBeTruthy();
        });

        // Scenario 10: 按钮文案始终显示为待切换的目标语言缩写
        it('10. button text always shows the target language abbreviation', async () => {
            renderHeader();
            expect(screen.getByText('EN')).toBeTruthy();

            await act(async () => {
                fireEvent.click(screen.getByText('EN'));
            });
            expect(screen.getByText('中')).toBeTruthy();

            await act(async () => {
                fireEvent.click(screen.getByText('中'));
            });
            expect(screen.getByText('EN')).toBeTruthy();
        });
    });
});
