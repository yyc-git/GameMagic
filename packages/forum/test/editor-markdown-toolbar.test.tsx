import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { ConfigProvider, theme } from 'antd';
import { createTestStore } from './helpers/renderWithProviders';
import { ForumEditor } from '../src/components/editor/ForumEditor';
import { SimpleEditor } from '../src/components/editor/SimpleEditor';
import type { ForumTag } from '../src/types';

// ── Mock external dependencies ──────────────────────────────────────────────

jest.mock('../src/hooks/useEditorUpload', () => ({
    useEditorUpload: () => ({
        fileInputRef: { current: null },
        uploading: false,
        handleImageUpload: jest.fn(),
        handleFileChange: jest.fn(),
        linkModalOpen: false,
        setLinkModalOpen: jest.fn(),
        linkTitle: '',
        setLinkTitle: jest.fn(),
        linkUrl: '',
        setLinkUrl: jest.fn(),
        handleInsertLink: jest.fn(),
        handleLinkConfirm: jest.fn(),
    }),
}));

jest.mock('../src/hooks/useEditorPreview', () => ({
    useEditorPreview: () => ({
        previewOpen: false,
        openPreview: jest.fn(),
        closePreview: jest.fn(),
        PreviewModal: () => null,
    }),
}));

// Mock EmojiPicker so tests don't need to handle its internals
jest.mock('../src/components/editor/EmojiPicker', () => ({
    EmojiPicker: () => <button data-testid="emoji-picker">Emoji</button>,
}));

// Mock @ant-design/x-markdown used by the preview modal
jest.mock('@ant-design/x-markdown', () => ({
    XMarkdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// ── Test helpers ─────────────────────────────────────────────────────────────

function renderWithProviders(ui: React.ReactElement) {
    const store = createTestStore();
    return render(
        <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
            <Provider store={store}>
                <MemoryRouter>{ui}</MemoryRouter>
            </Provider>
        </ConfigProvider>
    );
}

const mockTags: ForumTag[] = [
    { _id: '1', name: 'Discussion', color: '#61afef', description: '', sortOrder: 1, postCount: 0 },
];

// ── Tests ────────────────────────────────────────────────────────────────────

describe('Editor Markdown Toolbar — ForumEditor', () => {
    const defaultProps = {
        title: '',
        content: '',
        tags: mockTags,
        selectedTagId: '',
        username: 'test-user',
        onTitleChange: jest.fn(),
        onContentChange: jest.fn(),
        onTagChange: jest.fn(),
    };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('Markdown mode', () => {
        it('renders H1 button and inserts "# " on click', () => {
            const onContentChange = jest.fn();
            renderWithProviders(
                <ForumEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const h1Btn = screen.getByText('H1');
            expect(h1Btn).toBeTruthy();
            fireEvent.click(h1Btn);
            expect(onContentChange).toHaveBeenCalledWith('# ');
        });

        it('renders H2 button and inserts "## " on click', () => {
            const onContentChange = jest.fn();
            renderWithProviders(
                <ForumEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const h2Btn = screen.getByText('H2');
            expect(h2Btn).toBeTruthy();
            fireEvent.click(h2Btn);
            expect(onContentChange).toHaveBeenCalledWith('## ');
        });

        it('renders H3 button and inserts "### " on click', () => {
            const onContentChange = jest.fn();
            renderWithProviders(
                <ForumEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const h3Btn = screen.getByText('H3');
            expect(h3Btn).toBeTruthy();
            fireEvent.click(h3Btn);
            expect(onContentChange).toHaveBeenCalledWith('### ');
        });

        it('renders OrderedListOutlined button and inserts "1. " on click', () => {
            const onContentChange = jest.fn();
            const { container } = renderWithProviders(
                <ForumEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const icon = container.querySelector('.anticon-ordered-list');
            expect(icon).toBeTruthy();
            const btn = icon!.closest('button');
            expect(btn).toBeTruthy();
            fireEvent.click(btn!);
            expect(onContentChange).toHaveBeenCalledWith('1. ');
        });

        it('renders UnorderedListOutlined button and inserts "- " on click', () => {
            const onContentChange = jest.fn();
            const { container } = renderWithProviders(
                <ForumEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const icon = container.querySelector('.anticon-unordered-list');
            expect(icon).toBeTruthy();
            const btn = icon!.closest('button');
            expect(btn).toBeTruthy();
            fireEvent.click(btn!);
            expect(onContentChange).toHaveBeenCalledWith('- ');
        });
    });

    describe('HTML mode', () => {
        it('does NOT render H1 button', () => {
            renderWithProviders(
                <ForumEditor {...defaultProps} contentType="html" />
            );

            expect(screen.queryByText('H1')).toBeNull();
        });

        it('does NOT render H2 button', () => {
            renderWithProviders(
                <ForumEditor {...defaultProps} contentType="html" />
            );

            expect(screen.queryByText('H2')).toBeNull();
        });

        it('does NOT render H3 button', () => {
            renderWithProviders(
                <ForumEditor {...defaultProps} contentType="html" />
            );

            expect(screen.queryByText('H3')).toBeNull();
        });

        it('does NOT render OrderedListOutlined icon', () => {
            const { container } = renderWithProviders(
                <ForumEditor {...defaultProps} contentType="html" />
            );

            expect(container.querySelector('.anticon-ordered-list')).toBeNull();
        });

        it('does NOT render UnorderedListOutlined icon', () => {
            const { container } = renderWithProviders(
                <ForumEditor {...defaultProps} contentType="html" />
            );

            expect(container.querySelector('.anticon-unordered-list')).toBeNull();
        });
    });
});

describe('Editor Markdown Toolbar — SimpleEditor', () => {
    const defaultProps = {
        content: '',
        username: 'test-user',
        onContentChange: jest.fn(),
    };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('Markdown mode', () => {
        it('renders H1 button and inserts "# " on click', () => {
            const onContentChange = jest.fn();
            renderWithProviders(
                <SimpleEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const h1Btn = screen.getByText('H1');
            expect(h1Btn).toBeTruthy();
            fireEvent.click(h1Btn);
            expect(onContentChange).toHaveBeenCalledWith('# ');
        });

        it('renders H2 button and inserts "## " on click', () => {
            const onContentChange = jest.fn();
            renderWithProviders(
                <SimpleEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const h2Btn = screen.getByText('H2');
            expect(h2Btn).toBeTruthy();
            fireEvent.click(h2Btn);
            expect(onContentChange).toHaveBeenCalledWith('## ');
        });

        it('renders H3 button and inserts "### " on click', () => {
            const onContentChange = jest.fn();
            renderWithProviders(
                <SimpleEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const h3Btn = screen.getByText('H3');
            expect(h3Btn).toBeTruthy();
            fireEvent.click(h3Btn);
            expect(onContentChange).toHaveBeenCalledWith('### ');
        });

        it('renders OrderedListOutlined button and inserts "1. " on click', () => {
            const onContentChange = jest.fn();
            const { container } = renderWithProviders(
                <SimpleEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const icon = container.querySelector('.anticon-ordered-list');
            expect(icon).toBeTruthy();
            const btn = icon!.closest('button');
            expect(btn).toBeTruthy();
            fireEvent.click(btn!);
            expect(onContentChange).toHaveBeenCalledWith('1. ');
        });

        it('renders UnorderedListOutlined button and inserts "- " on click', () => {
            const onContentChange = jest.fn();
            const { container } = renderWithProviders(
                <SimpleEditor {...defaultProps} onContentChange={onContentChange} contentType="markdown" />
            );

            const icon = container.querySelector('.anticon-unordered-list');
            expect(icon).toBeTruthy();
            const btn = icon!.closest('button');
            expect(btn).toBeTruthy();
            fireEvent.click(btn!);
            expect(onContentChange).toHaveBeenCalledWith('- ');
        });

        describe('cursor position tracking', () => {
            it('inserts "# " at cursor position 0 (beginning) when content is non-empty', () => {
                const onContentChange = jest.fn();
                const { container } = renderWithProviders(
                    <SimpleEditor {...defaultProps} content="Hello World" onContentChange={onContentChange} contentType="markdown" />
                );

                const textarea = container.querySelector('textarea')!;
                textarea.selectionStart = 0;
                textarea.selectionEnd = 0;
                fireEvent.select(textarea);

                fireEvent.click(screen.getByText('H1'));
                expect(onContentChange).toHaveBeenCalledWith('# Hello World');
            });

            it('inserts "# " at cursor position 6 (middle) when content is non-empty', () => {
                const onContentChange = jest.fn();
                const { container } = renderWithProviders(
                    <SimpleEditor {...defaultProps} content="Hello World" onContentChange={onContentChange} contentType="markdown" />
                );

                const textarea = container.querySelector('textarea')!;
                textarea.selectionStart = 6;
                textarea.selectionEnd = 6;
                fireEvent.select(textarea);

                fireEvent.click(screen.getByText('H1'));
                expect(onContentChange).toHaveBeenCalledWith('Hello # World');
            });

            it('inserts "# " at cursor position 11 (end) when content is non-empty', () => {
                const onContentChange = jest.fn();
                const { container } = renderWithProviders(
                    <SimpleEditor {...defaultProps} content="Hello World" onContentChange={onContentChange} contentType="markdown" />
                );

                const textarea = container.querySelector('textarea')!;
                textarea.selectionStart = 11;
                textarea.selectionEnd = 11;
                fireEvent.select(textarea);

                fireEvent.click(screen.getByText('H1'));
                expect(onContentChange).toHaveBeenCalledWith('Hello World# ');
            });
        });
    });
});
