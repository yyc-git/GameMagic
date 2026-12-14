import React from 'react';
import { render, waitFor, fireEvent } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ConfigProvider, theme, App } from 'antd';
import { List } from 'immutable';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { createTestStore } from '../../helpers/renderWithProviders';
import { setLanguage } from '../../../src/i18n/useForumI18n';
import { PostDetailPage } from '../../../src/pages/PostDetailPage';
import { PostEditPage } from '../../../src/pages/PostEditPage';
import { useEditorPreview } from '../../../src/hooks/useEditorPreview';
import type { ForumPost } from '../../../src/types';

/**
 * BDD: markdown newline / strikethrough fidelity — 真链 = 编辑页保存 → 详情页渲染。
 *
 * Only the CloudBase data layer (api/forumService) and the translate service are
 * mocked (external I/O). The page components and the markdown renderer
 * (@ant-design/x-markdown) are the real production code.
 */

jest.mock('../../../src/api/forumService', () => ({
    getPostById: jest.fn(),
    getCommentsByPost: jest.fn().mockResolvedValue({ comments: [] }),
    hasLiked: jest.fn().mockResolvedValue(false),
    isSubscribed: jest.fn().mockResolvedValue(false),
    incrementPostViewCount: jest.fn().mockResolvedValue(undefined),
    markAsReadByAdmin: jest.fn().mockResolvedValue(undefined),
    updatePost: jest.fn().mockResolvedValue({ _id: 'p1' }),
    createPost: jest.fn().mockResolvedValue({ _id: 'p1' }),
    getAllTags: jest.fn().mockResolvedValue([]),
    getForumUser: jest.fn().mockResolvedValue(null),
    getNotifications: jest.fn().mockResolvedValue({ notifications: [], total: 0 }),
    getUnreadCount: jest.fn().mockResolvedValue(0),
    markAsRead: jest.fn().mockResolvedValue(undefined),
    markAsReadByPost: jest.fn().mockResolvedValue(undefined),
    callNotificationCloudFunction: jest.fn().mockResolvedValue(undefined),
    withTimeout: jest.fn((p: Promise<unknown>) => p),
}));

jest.mock('../../../src/api/translateService', () => ({
    autoTranslate: jest.fn().mockResolvedValue({ contentLang: 'zh' }),
    getTranslationWarningText: jest.fn().mockReturnValue(undefined),
    detectLanguage: jest.fn(() => 'zh'),
    translateText: jest.fn((text: string) => Promise.resolve(text)),
}));

jest.mock('localforage', () => ({
    createInstance: jest.fn().mockReturnValue({
        getItem: jest.fn().mockResolvedValue(null),
        setItem: jest.fn().mockResolvedValue(undefined),
        removeItem: jest.fn().mockResolvedValue(undefined),
    }),
}));

const serviceMock = () => jest.requireMock('../../../src/api/forumService') as any;

// ── Fixtures ────────────────────────────────────────────────────────────────

const TWO_LINES = '预制件：\n如军车模型等';
const STRIKE_TWO_LINES = '~~内容完全由模组定制\n玩家只订阅关卡模组~~';
const TWO_PARAGRAPHS = '第一段\n\n第二段';

function buildPost(content: string): ForumPost {
    return {
        _id: 'p1',
        title: 'Markdown 换行测试',
        content,
        contentPreview: content.slice(0, 40),
        authorId: '',
        authorName: 'admin',
        tagId: 'tag-1',
        tagName: '讨论',
        isPinned: false,
        isEssence: false,
        qaStatus: null,
        bugStatus: null,
        viewCount: 1,
        commentCount: 0,
        likeCount: 0,
        imageIds: [],
        createdAt: 1,
        updatedAt: 1,
        lastReplyAt: 1,
    } as ForumPost;
}

const WRAPPER_STORE = {
    auth: { isLoggedIn: true, username: 'admin', loading: false, error: null },
    forum: { tags: List(), tagsLoading: false, tagsError: null },
    notifications: { notifications: List(), unreadCount: 0, loading: false, error: null },
};

function renderPage(ui: React.ReactElement, route: string) {
    const store = createTestStore(WRAPPER_STORE);
    return render(
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <App>
                    <Provider store={store}>
                        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
                    </Provider>
                </App>
            </ConfigProvider>
        </HelmetProvider>
    );
}

function renderPostDetail(post: ForumPost) {
    serviceMock().getPostById.mockResolvedValue(post);
    return renderPage(
        <Routes>
            <Route path="/post/:postId" element={<PostDetailPage />} />
        </Routes>,
        '/post/p1'
    );
}

/** Real chain step 1: drive the edit page to save `content` untouched, return what reached updatePost. */
async function saveThroughEditPage(content: string): Promise<string> {
    serviceMock().getPostById.mockResolvedValue(buildPost(content));
    const { container } = renderPage(
        <Routes>
            <Route path="/post/:postId/edit" element={<PostEditPage />} />
        </Routes>,
        '/post/p1/edit'
    );
    await waitFor(() => {
        const textarea = container.querySelector('textarea') as HTMLTextAreaElement | null;
        expect(textarea?.value).toBe(content);
    });
    const submit = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.replace(/\s/g, '') === '保存');
    expect(submit).toBeTruthy();
    fireEvent.click(submit!);
    await waitFor(() => expect(serviceMock().updatePost).toHaveBeenCalled());
    const calls = serviceMock().updatePost.mock.calls;
    return calls[calls.length - 1][1].content as string;
}

function contentBlock(): Element | null {
    return document.querySelector('.post-detail-content');
}

function paragraphsIn(root: Element | null): Element[] {
    if (!root) return [];
    return Array.from(root.querySelectorAll('p'));
}

// Harness that opens the real editor preview modal (production hook, real renderer).
function PreviewHarness({ content }: { content: string }) {
    const preview = useEditorPreview();
    React.useEffect(() => {
        preview.openPreview();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return <preview.PreviewModal content={content} />;
}

// ── Feature ────────────────────────────────────────────────────────────────

const feature = loadFeature('test/integration/forum-markdown-newline/forum-markdown-newline.feature');

defineFeature(feature, (test) => {
    beforeEach(() => {
        jest.clearAllMocks();
        setLanguage('zh');
        document.body.innerHTML = '';
    });

    test('Editing a post keeps the author\'s single line breaks', ({ given, when, then, and }) => {
        given(/^a post authored by "([^"]+)" whose content is two lines separated by one line feed$/, (author: string) => {
            expect(author).toBe('admin');
        });

        when(/^"([^"]+)" opens the edit page and submits without changing the text$/, async (editor: string) => {
            expect(editor).toBe('admin');
            const saved = await saveThroughEditPage(TWO_LINES);
            expect(typeof saved).toBe('string');
        });

        then(/^the content handed to updatePost keeps exactly one line feed$/, () => {
            const content = serviceMock().updatePost.mock.calls[0][1].content as string;
            expect(content).toBe(TWO_LINES);
            expect((content.match(/\n/g) || []).length).toBe(1);
        });

        and(/^the content handed to updatePost has no blank line$/, () => {
            const content = serviceMock().updatePost.mock.calls[0][1].content as string;
            expect(content.includes('\n\n')).toBe(false);
        });
    });

    test('Two lines written in the editor stay in one paragraph after saving', ({ given, when, then, and }) => {
        given(/^a post authored by "([^"]+)" whose content is two lines separated by one line feed$/, () => {
            /* fixture used by when-step */
        });

        when(/^"([^"]+)" opens the edit page, submits, and the saved content is rendered on the detail page$/, async () => {
            const saved = await saveThroughEditPage(TWO_LINES);
            renderPostDetail(buildPost(saved));
            await waitFor(() => {
                const block = contentBlock();
                expect(block?.textContent).toContain('预制件：');
                expect(block?.textContent).toContain('如军车模型等');
            });
        });

        then(/^the rendered content block has exactly 1 paragraph$/, () => {
            expect(paragraphsIn(contentBlock())).toHaveLength(1);
        });

        and(/^the paragraph contains a line break element so the two lines stay in one block$/, () => {
            expect(contentBlock()!.querySelector('br')).not.toBeNull();
        });
    });

    test('Strikethrough spanning two lines still renders after saving', ({ given, when, then }) => {
        given(/^a post authored by "([^"]+)" whose content is a strikethrough marker spanning two lines$/, () => {
            /* fixture used by when-step */
        });

        when(/^"([^"]+)" opens the edit page, submits, and the saved content is rendered on the detail page$/, async () => {
            const saved = await saveThroughEditPage(STRIKE_TWO_LINES);
            renderPostDetail(buildPost(saved));
            await waitFor(() => {
                const block = contentBlock();
                expect(block?.textContent).toContain('内容完全由模组定制');
                expect(block?.textContent).toContain('玩家只订阅关卡模组');
            });
        });

        then(/^the rendered content block contains a strikethrough element$/, () => {
            expect(contentBlock()!.querySelector('del')).not.toBeNull();
        });
    });

    test('An author-typed blank line still starts a new paragraph', ({ given, when, then }) => {
        given(/^a post authored by "([^"]+)" whose content is two paragraphs separated by a blank line$/, () => {
            /* fixture used by when-step */
        });

        when(/^"([^"]+)" opens the edit page, submits, and the saved content is rendered on the detail page$/, async () => {
            const saved = await saveThroughEditPage(TWO_PARAGRAPHS);
            renderPostDetail(buildPost(saved));
            await waitFor(() => {
                expect(contentBlock()?.textContent).toContain('第一段');
                expect(contentBlock()?.textContent).toContain('第二段');
            });
        });

        then(/^the rendered content block has exactly 2 paragraphs$/, () => {
            expect(paragraphsIn(contentBlock())).toHaveLength(2);
        });
    });

    test('Editor preview keeps single line breaks in one paragraph', ({ given, when, then }) => {
        given(/^the editor preview receives two lines separated by one line feed$/, () => {
            /* fixture used by when-step */
        });

        when(/^the preview modal renders it$/, async () => {
            renderPage(<PreviewHarness content={TWO_LINES} />, '/');
            await waitFor(() => {
                expect(document.querySelector('.forum-editor-preview-modal')).not.toBeNull();
            });
        });

        then(/^the preview content block has exactly 1 paragraph$/, () => {
            const modal = document.querySelector('.forum-editor-preview-modal');
            expect(modal).not.toBeNull();
            expect(paragraphsIn(modal as Element)).toHaveLength(1);
        });
    });
});
