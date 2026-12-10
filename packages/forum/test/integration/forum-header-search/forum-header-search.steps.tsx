// test-change: mock getUnreadCount，消除 Header 轮询真实 CloudBase 的 open handle，断言未动
// bug-files: packages/forum/src/components/layout/Header.tsx
import { fireEvent, screen } from '@testing-library/react';
import { List } from 'immutable';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { useLocation } from 'react-router-dom';
import { Header } from '../../../src/components/layout/Header';
import { setLanguage } from '../../../src/i18n/useForumI18n';
import { renderWithProviders } from '../../helpers/renderWithProviders';

const feature = loadFeature('test/integration/forum-header-search/forum-header-search.feature');

// 登录态 Header 会挂载 NotificationBell 并轮询未读数；本套件不测网络，
// mock 掉该读取以避免真实 CloudBase 匿名登录留下 TCP socket（open handle）。
jest.mock('../../../src/api/forumService', () => {
    const actual = jest.requireActual('../../../src/api/forumService');
    return {
        ...actual,
        getUnreadCount: jest.fn().mockResolvedValue(0),
    };
});

function SearchRouteSpy() {
    const location = useLocation();
    if (!location.pathname.startsWith('/search')) {
        return null;
    }
    return <div data-testid="search-route" data-query={location.search} />;
}

type RenderHeaderOptions = {
    isLoggedIn?: boolean;
    username?: string | null;
};

const renderHeader = (options: RenderHeaderOptions = {}) => {
    setLanguage('zh');
    const { isLoggedIn = false, username = null } = options;
    return renderWithProviders(
        <>
            <Header />
            <SearchRouteSpy />
        </>,
        {
            preloadedState: {
                auth: { isLoggedIn, username, loading: false, error: null },
                forum: { tags: List(), tagsLoading: false, tagsError: null },
            },
        }
    );
};

const getSearchToggle = () => {
    const toggle = document.querySelector('.header-search-toggle');
    if (!toggle) {
        throw new Error('搜索折叠按钮不存在于 DOM');
    }
    return toggle as HTMLButtonElement;
};

const getHeaderCenter = () => {
    const center = document.querySelector('.header-center');
    if (!center) {
        throw new Error('搜索中心区不存在于 DOM');
    }
    return center as Element;
};

const getSearchInput = () => {
    const input = document.querySelector('.header-search input');
    if (!input) {
        throw new Error('搜索输入框不存在于 DOM');
    }
    return input as HTMLInputElement;
};

const expectHeaderCenterOpen = (expected: boolean) => {
    expect(getHeaderCenter().classList.contains('is-open')).toBe(expected);
};

defineFeature(feature, (test) => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('点击搜索图标展开搜索框', ({ given, when, then, and }) => {
        given(/^未登录用户渲染论坛头部$/, () => {
            renderHeader();
        });

        when(/^点击搜索折叠按钮$/, () => {
            fireEvent.click(getSearchToggle());
        });

        then(/^搜索折叠按钮的 aria-expanded 为 "(true|false)"$/, (expected) => {
            expect(getSearchToggle().getAttribute('aria-expanded')).toBe(expected);
        });

        and(/^搜索中心区包含 is-open 类$/, () => {
            expectHeaderCenterOpen(true);
        });

        and(/^搜索输入框存在于 DOM 中$/, () => {
            expect(getSearchInput()).not.toBeNull();
        });
    });

    test('再次点击收起搜索框', ({ given, when, then, and }) => {
        given(/^未登录用户渲染论坛头部$/, () => {
            renderHeader();
        });

        when(/^点击搜索折叠按钮$/, () => {
            fireEvent.click(getSearchToggle());
        });

        and(/^再次点击搜索折叠按钮$/, () => {
            fireEvent.click(getSearchToggle());
        });

        then(/^搜索折叠按钮的 aria-expanded 为 "(true|false)"$/, (expected) => {
            expect(getSearchToggle().getAttribute('aria-expanded')).toBe(expected);
        });

        and(/^搜索中心区不包含 is-open 类$/, () => {
            expectHeaderCenterOpen(false);
        });
    });

    test('输入有值后失焦保持展开', ({ given, when, then, and }) => {
        given(/^未登录用户渲染论坛头部$/, () => {
            renderHeader();
        });

        when(/^点击搜索折叠按钮$/, () => {
            fireEvent.click(getSearchToggle());
        });

        and(/^在搜索输入框输入 "(.+)"$/, (value) => {
            fireEvent.change(getSearchInput(), { target: { value } });
        });

        and(/^搜索输入框失焦$/, () => {
            fireEvent.blur(getSearchInput());
        });

        then(/^搜索折叠按钮的 aria-expanded 为 "(true|false)"$/, (expected) => {
            expect(getSearchToggle().getAttribute('aria-expanded')).toBe(expected);
        });

        and(/^搜索中心区包含 is-open 类$/, () => {
            expectHeaderCenterOpen(true);
        });
    });

    test('输入为空失焦后收起', ({ given, when, then, and }) => {
        given(/^未登录用户渲染论坛头部$/, () => {
            renderHeader();
        });

        when(/^点击搜索折叠按钮$/, () => {
            fireEvent.click(getSearchToggle());
        });

        and(/^搜索输入框失焦$/, () => {
            fireEvent.blur(getSearchInput());
        });

        then(/^搜索折叠按钮的 aria-expanded 为 "(true|false)"$/, (expected) => {
            expect(getSearchToggle().getAttribute('aria-expanded')).toBe(expected);
        });

        and(/^搜索中心区不包含 is-open 类$/, () => {
            expectHeaderCenterOpen(false);
        });
    });

    test('提交搜索后收起并跳转搜索页', ({ given, when, then, and }) => {
        given(/^未登录用户渲染论坛头部$/, () => {
            renderHeader();
        });

        when(/^点击搜索折叠按钮$/, () => {
            fireEvent.click(getSearchToggle());
        });

        and(/^在搜索输入框输入 "(.+)"$/, (value) => {
            fireEvent.change(getSearchInput(), { target: { value } });
        });

        and(/^按下回车提交搜索$/, () => {
            fireEvent.keyDown(getSearchInput(), { key: 'Enter', keyCode: 13, which: 13 });
        });

        then(/^搜索中心区不包含 is-open 类$/, () => {
            expectHeaderCenterOpen(false);
        });

        and(/^路由跳转到搜索页且携带查询参数 "(.+)"$/, (value) => {
            expect(screen.getByTestId('search-route').getAttribute('data-query')).toBe(`?q=${encodeURIComponent(value)}`);
        });
    });

    test('登录态图标按钮具有可访问名', ({ given, then, and }) => {
        given(/^登录用户 "(.+)" 渲染论坛头部$/, (username) => {
            renderHeader({ isLoggedIn: true, username });
        });

        then(/^发帖按钮的可访问名为 "(.+)"$/, (expected) => {
            expect(screen.getByRole('button', { name: expected })).toBeTruthy();
        });

        and(/^用户按钮的可访问名为 "(.+)"$/, (expected) => {
            expect(screen.getByRole('button', { name: expected })).toBeTruthy();
        });
    });
});
