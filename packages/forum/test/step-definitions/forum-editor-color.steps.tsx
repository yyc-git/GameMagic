// bug-files: packages/forum/src/components/editor/ForumEditor.tsx, packages/forum/src/components/editor/SimpleEditor.tsx, packages/forum/src/utils/markdownSelection.ts, packages/forum/src/constants/editorColors.ts
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { ConfigProvider, theme } from 'antd';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { XMarkdown } from '@ant-design/x-markdown';
import { ForumEditor } from '../../src/components/editor/ForumEditor';
import { SimpleEditor } from '../../src/components/editor/SimpleEditor';
import { EDITOR_COLOR_PALETTE } from '../../src/constants/editorColors';
import { repairTranslatedMarkdown } from '../../src/utils/bilingual';
import { sanitizeHtml } from '../../src/utils/sanitizeHtml';
import { createTestStore } from '../helpers/renderWithProviders';

const feature = loadFeature('test/features/forum-editor-color.feature');

type EditorKind = 'forum' | 'simple';
type EditorMode = 'markdown' | 'html';

interface HarnessProps {
    editor: EditorKind;
    contentType: EditorMode;
    initialContent: string;
}

function kindOf(editorName: string): EditorKind {
    return editorName === 'SimpleEditor' ? 'simple' : 'forum';
}

function EditorHarness({ editor, contentType, initialContent }: HarnessProps) {
    const [content, setContent] = React.useState(initialContent);
    const [store] = React.useState(() => createTestStore());
    const body = editor === 'simple' ? (
        <SimpleEditor
            content={content}
            username="tester"
            contentType={contentType}
            onContentChange={setContent}
        />
    ) : (
        <ForumEditor
            title=""
            content={content}
            tags={[]}
            selectedTagId=""
            username="tester"
            onTitleChange={() => {}}
            onContentChange={setContent}
            onTagChange={() => {}}
            contentType={contentType}
        />
    );
    return (
        <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
            <Provider store={store}>
                <MemoryRouter>{body}</MemoryRouter>
            </Provider>
        </ConfigProvider>
    );
}

function mountEditor(editor: EditorKind, contentType: EditorMode, initialContent: string) {
    return render(<EditorHarness editor={editor} contentType={contentType} initialContent={initialContent} />);
}

function textareaOf(container: HTMLElement): HTMLTextAreaElement {
    const el = container.querySelector('textarea');
    if (!el) {
        throw new Error('markdown textarea not found');
    }
    return el as HTMLTextAreaElement;
}

function selectText(el: HTMLTextAreaElement, start: number, end: number) {
    fireEvent.focus(el);
    el.setSelectionRange(start, end);
    fireEvent.select(el);
}

function toolbarButton(container: HTMLElement, iconName: string): HTMLElement {
    const icon = container.querySelector(`.anticon-${iconName}`);
    const button = icon ? icon.closest('button') : null;
    if (!button) {
        throw new Error(`toolbar icon "${iconName}" not found`);
    }
    return button;
}

function clickIcon(container: HTMLElement, iconName: string) {
    const button = toolbarButton(container, iconName);
    fireEvent.mouseDown(button);
    fireEvent.mouseUp(button);
    fireEvent.click(button);
}

function pressIconOnly(container: HTMLElement, iconName: string): boolean {
    return fireEvent.mouseDown(toolbarButton(container, iconName));
}

async function clickColor(container: HTMLElement, value: string) {
    clickIcon(container, 'font-colors');
    const option = await waitFor(() => {
        const el = document.querySelector(`.forum-editor-color-option[data-color="${value}"]`);
        if (!el) {
            throw new Error(`color option ${value} not rendered`);
        }
        return el as HTMLElement;
    });
    fireEvent.click(option);
}

async function markdownColorOptions(): Promise<HTMLElement[]> {
    return waitFor(() => {
        const list = Array.from(document.querySelectorAll('.forum-editor-color-option')) as HTMLElement[];
        if (list.length === 0) {
            throw new Error('markdown color dropdown not rendered');
        }
        return list;
    });
}

function hexToRgb(hex: string): string {
    const value = hex.replace('#', '');
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    return `rgb(${r}, ${g}, ${b})`;
}

function defineMarkdownScenarios(test: any) {
    test('<editor> Markdown 模式框选文字后加粗', ({ given, when, then, and }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) Markdown 模式内容为 "Hello world" 且选区为 "world"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'markdown', 'Hello world').container;
            selectText(textareaOf(container), 6, 11);
        });

        when(/^用户点击加粗按钮$/, () => {
            clickIcon(container, 'bold');
        });

        then(/^内容应为 "(.*)"$/, async (expected: string) => {
            await waitFor(() => {
                expect(textareaOf(container).value).toBe(expected);
            });
        });

        and(/^选区应仍覆盖 "([^"]+)"$/, async (word: string) => {
            await waitFor(() => {
                const textarea = textareaOf(container);
                expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe(word);
            });
        });
    });

    test('<editor> Markdown 模式框选文字后加删除线', ({ given, when, then }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) Markdown 模式内容为 "Hello world" 且选区为 "world"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'markdown', 'Hello world').container;
            selectText(textareaOf(container), 6, 11);
        });

        when(/^用户点击删除线按钮$/, () => {
            clickIcon(container, 'strikethrough');
        });

        then(/^内容应为 "(.*)"$/, async (expected: string) => {
            await waitFor(() => {
                expect(textareaOf(container).value).toBe(expected);
            });
        });
    });

    test('<editor> Markdown 模式框选文字后设置红色', ({ given, when, then }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) Markdown 模式内容为 "Hello world" 且选区为 "world"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'markdown', 'Hello world').container;
            selectText(textareaOf(container), 6, 11);
        });

        when(/^用户在颜色下拉中选择 "([^"]+)"$/, async (value: string) => {
            await clickColor(container, value);
        });

        then(/^内容应为 "(.*)"$/, async (expected: string) => {
            await waitFor(() => {
                expect(textareaOf(container).value).toBe(expected);
            });
        });
    });

    test('<editor> Markdown 模式无选区时点击加粗', ({ given, when, then, and }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) Markdown 模式内容为 "Hello " 且光标位置为 (\d+)$/, (editor: string, position: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'markdown', 'Hello ').container;
            selectText(textareaOf(container), Number(position), Number(position));
        });

        when(/^用户点击加粗按钮$/, () => {
            clickIcon(container, 'bold');
        });

        then(/^内容应为 "(.*)"$/, async (expected: string) => {
            await waitFor(() => {
                expect(textareaOf(container).value).toBe(expected);
            });
        });

        and(/^光标应落在两个 \*\* 之间$/, async () => {
            await waitFor(() => {
                const textarea = textareaOf(container);
                expect(textarea.selectionStart).toBe(8);
                expect(textarea.selectionEnd).toBe(8);
            });
        });
    });

    test('<editor> Markdown 模式从未聚焦时点击加粗插入到末尾', ({ given, when, then }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) Markdown 模式内容为 "(.*)" 且从未选择过文本$/, (editor: string, content: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'markdown', content).container;
        });

        when(/^用户点击加粗按钮$/, () => {
            clickIcon(container, 'bold');
        });

        then(/^未聚焦插入结果应为 "(.*)"$/, async (expected: string) => {
            await waitFor(() => {
                expect(textareaOf(container).value).toBe(expected);
            });
            expect(textareaOf(container).value.slice(-4)).toBe('****');
        });
    });

    test('<editor> Markdown 模式颜色下拉固定 8 色', ({ given, then }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) Markdown 模式内容为 "Hello world" 且选区为 "world"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'markdown', 'Hello world').container;
            selectText(textareaOf(container), 6, 11);
        });

        then(/^Markdown 颜色下拉应只有 8 个预设色$/, async () => {
            clickIcon(container, 'font-colors');
            const items = await markdownColorOptions();
            expect(items.length).toBe(EDITOR_COLOR_PALETTE.length);
            expect(items.map((item) => item.getAttribute('data-color'))).toEqual(EDITOR_COLOR_PALETTE);
        });
    });

    test('<editor> 工具栏按钮按下时阻止默认行为并保持选区', ({ given, when, then }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;
        let results: Array<{ icon: string; defaultAllowed: boolean; selection: [number, number] }> = [];

        given(/^(ForumEditor|SimpleEditor) Markdown 模式内容为 "Hello world" 且选区为 "world"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'markdown', 'Hello world').container;
            selectText(textareaOf(container), 6, 11);
        });

        when(/^用户依次按下加粗、删除线、颜色按钮$/, () => {
            results = ['bold', 'strikethrough', 'font-colors'].map((iconName) => {
                const button = toolbarButton(container, iconName);
                const defaultAllowed = fireEvent.mouseDown(button);
                const textarea = textareaOf(container);
                const selection: [number, number] = [textarea.selectionStart, textarea.selectionEnd];
                fireEvent.mouseUp(button);
                return { icon: iconName, defaultAllowed, selection };
            });
        });

        then(/^三个按钮的默认行为均被阻止且选区保持不变$/, () => {
            results.forEach((result) => {
                const textarea = textareaOf(container);
                expect(result.defaultAllowed).toBe(false);
                expect([textarea.selectionStart, textarea.selectionEnd]).toEqual(result.selection);
            });
        });
    });
}

function defineHtmlScenarios(test: any) {
    test('<editor> 富文本模式工具栏提供固定 8 色颜色按钮', ({ given, then, and }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) 编辑器处于富文本模式$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'html', '').container;
        });

        then(/^工具栏应包含颜色按钮$/, () => {
            expect(container.querySelector('.ql-color')).toBeTruthy();
        });

        and(/^Quill 颜色板应只有 8 个预设色（不含自定义取色）$/, () => {
            const items = Array.from(container.querySelectorAll('.ql-color .ql-picker-item'));
            expect(items.length).toBe(EDITOR_COLOR_PALETTE.length);
            expect(items.map((item) => item.getAttribute('data-value'))).toEqual(EDITOR_COLOR_PALETTE);
        });
    });

    test('<editor> 富文本模式加载既有 HTML 保留 blockquote', ({ given, then }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) 富文本模式内容为 "<blockquote>quote<\/blockquote>"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'html', '<blockquote>quote</blockquote>').container;
        });

        then(/^编辑器正文中应存在 blockquote 元素$/, async () => {
            await waitFor(() => {
                const editor = container.querySelector('.ql-editor');
                if (!editor) {
                    throw new Error('.ql-editor not rendered');
                }
                expect(editor.querySelector('blockquote')).toBeTruthy();
                expect(editor.querySelector('blockquote')!.textContent).toBe('quote');
            });
        });
    });

    test('<editor> 富文本模式加载既有 HTML 保留颜色', ({ given, then }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;

        given(/^(ForumEditor|SimpleEditor) 富文本模式内容为 "<p><span style="color:#f5222d">red<\/span><\/p>"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'html', '<p><span style="color:#f5222d">red</span></p>').container;
        });

        then(/^编辑器正文中应存在红色 span 元素$/, async () => {
            await waitFor(() => {
                const editor = container.querySelector('.ql-editor');
                if (!editor) {
                    throw new Error('.ql-editor not rendered');
                }
                const span = editor.querySelector('span[style]');
                expect(span).toBeTruthy();
                expect(span!.textContent).toBe('red');
                expect(window.getComputedStyle(span as Element).color).toBe(hexToRgb('#f5222d'));
            });
        });
    });
}

function defineRenderScenarios(test: any) {
    test('渲染侧保留颜色与删除线', ({ given, when, then, and }: any) => {
        let markdown = '';
        let container: HTMLElement;

        given(/^内容为 "(.*)"$/, (content: string) => {
            markdown = content;
        });

        when(/^用真实的 XMarkdown 渲染该内容$/, () => {
            const view = render(<XMarkdown>{markdown}</XMarkdown>);
            container = view.container;
        });

        then(/^DOM 中应存在 del 元素$/, () => {
            expect(container.querySelector('del')).toBeTruthy();
        });

        and(/^DOM 中应存在 style 含 "#([0-9a-fA-F]{6})" 的 span 元素$/, (hex: string) => {
            const span = container.querySelector('span[style]');
            expect(span).toBeTruthy();
            const computed = window.getComputedStyle(span as Element).color;
            expect(computed).toBe(hexToRgb(`#${hex}`));
        });
    });
}

function defineComboScenarios(test: any) {
    test('编辑器加粗输出经真实 XMarkdown 渲染为 strong', ({ given, when, then, and }: any) => {
        let container: HTMLElement;
        let rendered: HTMLElement;

        given(/^Markdown 模式内容为 "Hello world" 且选区为 "world"$/, () => {
            container = mountEditor('forum', 'markdown', 'Hello world').container;
            selectText(textareaOf(container), 6, 11);
        });

        when(/^用户点击加粗按钮$/, () => {
            clickIcon(container, 'bold');
        });

        then(/^将编辑器输出用真实的 XMarkdown 渲染$/, async () => {
            await waitFor(() => {
                expect(textareaOf(container).value).toBe('Hello **world**');
            });
            const view = render(<XMarkdown>{textareaOf(container).value}</XMarkdown>);
            rendered = view.container;
        });

        and(/^DOM 中 strong 元素应包含 "world"$/, () => {
            const strong = rendered.querySelector('strong');
            expect(strong).toBeTruthy();
            expect(strong!.textContent).toBe('world');
        });
    });

    test('编辑器颜色输出经真实 XMarkdown 渲染为带色 span', ({ given, when, then, and }: any) => {
        let container: HTMLElement;
        let rendered: HTMLElement;

        given(/^Markdown 模式内容为 "Hello world" 且选区为 "world"$/, () => {
            container = mountEditor('forum', 'markdown', 'Hello world').container;
            selectText(textareaOf(container), 6, 11);
        });

        when(/^用户在颜色下拉中选择 "([^"]+)"$/, async (value: string) => {
            await clickColor(container, value);
        });

        then(/^将编辑器输出用真实的 XMarkdown 渲染$/, async () => {
            await waitFor(() => {
                expect(textareaOf(container).value).toContain('<span style="color:#f5222d">world</span>');
            });
            const view = render(<XMarkdown>{textareaOf(container).value}</XMarkdown>);
            rendered = view.container;
        });

        and(/^DOM 中 span 元素颜色应为 "#([0-9a-fA-F]{6})"$/, (hex: string) => {
            const span = rendered.querySelector('span[style]');
            expect(span).toBeTruthy();
            expect(window.getComputedStyle(span as Element).color).toBe(hexToRgb(`#${hex}`));
        });
    });
}

function defineProductionPipelineScenarios(test: any) {
    test('<editor> Markdown 编辑器输出经真实双语修复与 XMarkdown 保留删除线与颜色', ({ given, when, then, and }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;
        let rendered: HTMLElement;

        given(/^(ForumEditor|SimpleEditor) Markdown 模式内容为 "Hello world 与 红"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'markdown', 'Hello world 与 红').container;
        });

        when(/^用户对 "world" 加删除线并对 "红" 设置红色$/, async () => {
            selectText(textareaOf(container), 6, 11);
            clickIcon(container, 'strikethrough');
            await waitFor(() => {
                expect(textareaOf(container).value).toBe('Hello ~~world~~ 与 红');
            });
            const afterStrike = textareaOf(container);
            const redStart = afterStrike.value.indexOf('红');
            selectText(afterStrike, redStart, redStart + 1);
            await clickColor(container, '#f5222d');
        });

        then(/^Markdown 输出应同时包含 "(.*)" 与 "(.*)"$/, async (strike: string, colored: string) => {
            const value = textareaOf(container).value;
            expect(value).toContain(strike);
            expect(value).toContain(colored);
        });

        and(/^经真实 repairTranslatedMarkdown 与 XMarkdown 渲染后应保留 del 元素与 "#([0-9a-fA-F]{6})" 颜色$/, (hex: string) => {
            const repaired = repairTranslatedMarkdown(textareaOf(container).value);
            rendered = render(<XMarkdown>{repaired}</XMarkdown>).container;
            const del = rendered.querySelector('del');
            expect(del).toBeTruthy();
            expect(del!.textContent).toBe('world');
            const span = rendered.querySelector('span[style]');
            expect(span).toBeTruthy();
            expect(window.getComputedStyle(span as Element).color).toBe(hexToRgb(`#${hex}`));
        });
    });

    test('<editor> 富文本编辑器产物经真实 sanitizeHtml 保留颜色', ({ given, when, then }: any) => {
        let container: HTMLElement;
        let kind: EditorKind;
        let rendered: HTMLElement;

        given(/^(ForumEditor|SimpleEditor) 富文本模式内容为 "<p><span style="color:#f5222d">red<\/span><\/p>"$/, (editor: string) => {
            kind = kindOf(editor);
            container = mountEditor(kind, 'html', '<p><span style="color:#f5222d">red</span></p>').container;
        });

        when(/^取编辑器产出的 HTML 并用真实 sanitizeHtml 清理后渲染$/, async () => {
            const editor = await waitFor(() => {
                const el = container.querySelector('.ql-editor');
                if (!el) {
                    throw new Error('.ql-editor not rendered');
                }
                return el as HTMLElement;
            });
            const produced = editor.innerHTML;
            expect(produced).toContain('color');
            const safe = sanitizeHtml(produced);
            rendered = render(<div dangerouslySetInnerHTML={{ __html: safe }} />).container;
        });

        then(/^渲染结果中的 span 颜色应为 "#([0-9a-fA-F]{6})"$/, (hex: string) => {
            const span = rendered.querySelector('span[style]');
            expect(span).toBeTruthy();
            expect(span!.textContent).toBe('red');
            expect(window.getComputedStyle(span as Element).color).toBe(hexToRgb(`#${hex}`));
        });
    });
}

defineFeature(feature, (test) => {
    defineMarkdownScenarios(test);
    defineHtmlScenarios(test);
    defineRenderScenarios(test);
    defineComboScenarios(test);
    defineProductionPipelineScenarios(test);
});
