// test-change: F10 测试类型收窄：剪贴板桩 any[] 改为 ClipboardItemStub[]，未改既有断言
import React from 'react';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { ConfigProvider, theme } from 'antd';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { createTestStore } from '../../helpers/renderWithProviders';
import { SimpleEditor } from '../../../src/components/editor/SimpleEditor';

// ============================================================
// Allowed external-boundary mocks only.
// Business logic (useEditorUpload + component rendering) is real.
// NOTE: jest.mock factories cannot reference outer variables (TDZ) in
// this ts-jest setup, so mocks are accessed via jest.requireMock below.
// ============================================================
jest.mock('../../../src/api/forumService', () => ({
    uploadImage: jest.fn(),
}));

jest.mock('../../../src/hooks/useAntdStatic', () => {
    const message = { error: jest.fn(), warning: jest.fn(), success: jest.fn() };
    return { useMessage: () => message, __message: message };
});

jest.mock('@ant-design/x-markdown', () => ({
    XMarkdown: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const mockUploadImage = (jest.requireMock('../../../src/api/forumService') as any).uploadImage as jest.Mock;
const mockMessageError = (jest.requireMock('../../../src/hooks/useAntdStatic') as any).__message.error as jest.Mock;

// ============================================================
// Environment setup (jsdom gaps — NOT business logic mocks)
// ============================================================
// Quill's getSelection(true) calls scrollIntoView → Range.getBoundingClientRect,
// which jsdom does not implement.
beforeAll(() => {
    (Range.prototype as any).getBoundingClientRect = () => ({
        top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0,
        x: 0, y: 0, toJSON: () => ({}),
    });
});

// compressImage depends on canvas/Image/URL which jsdom does not truly implement.
// These stubs are installed ONLY while the >300KB compress scenario runs.
let compressStubsInstalled = false;
const saved = {
    Image: (globalThis as any).Image,
    createObjectURL: (URL as any).createObjectURL,
    revokeObjectURL: (URL as any).revokeObjectURL,
    getContext: HTMLCanvasElement.prototype.getContext,
    toBlob: HTMLCanvasElement.prototype.toBlob,
};

function installCompressStubs() {
    if (compressStubsInstalled) return;
    compressStubsInstalled = true;
    (globalThis as any).Image = class {
        width = 100;
        height = 100;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_v: string) {
            setTimeout(() => this.onload && this.onload(), 0);
        }
    };
    (URL as any).createObjectURL = jest.fn(() => 'blob:mock');
    (URL as any).revokeObjectURL = jest.fn();
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: jest.fn() })) as any;
    HTMLCanvasElement.prototype.toBlob = ((cb: (b: Blob | null) => void) => {
        cb(new Blob([new Uint8Array(100)], { type: 'image/jpeg' }));
    }) as any;
}

function restoreCompressStubs() {
    if (!compressStubsInstalled) return;
    compressStubsInstalled = false;
    (globalThis as any).Image = saved.Image;
    (URL as any).createObjectURL = saved.createObjectURL;
    (URL as any).revokeObjectURL = saved.revokeObjectURL;
    HTMLCanvasElement.prototype.getContext = saved.getContext;
    HTMLCanvasElement.prototype.toBlob = saved.toBlob;
}

// ============================================================
// Test harness — renders the REAL SimpleEditor (real path)
// ============================================================
const feature = loadFeature('test/integration/forum-paste-image/forum-paste-image.feature');

let container: HTMLElement;
let lastPasteEvent: Event | null = null;

function Harness({ mode }: { mode: 'markdown' | 'html' }) {
    const [content, setContent] = React.useState('');
    return (
        <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
            <Provider store={createTestStore()}>
                <MemoryRouter>
                    <SimpleEditor
                        content={content}
                        username="player1"
                        contentType={mode}
                        onContentChange={setContent}
                    />
                </MemoryRouter>
            </Provider>
        </ConfigProvider>
    );
}

function renderEditor(mode: 'markdown' | 'html') {
    const result = render(<Harness mode={mode} />);
    container = result.container;
}

function makeFile(name: string, type: string, size = 10): File {
    return new File([new Uint8Array(size)], name, { type });
}

function imageItem(file: File) {
    return { kind: 'file', type: file.type, getAsFile: () => file };
}

interface ClipboardItemStub {
    kind: string;
    type: string;
    getAsFile: () => File | null;
}

function makePasteEvent(clipboardItems: ClipboardItemStub[], clipboardFiles: File[]): Event {
    const clipboardData = {
        items: clipboardItems,
        files: clipboardFiles,
        types: [],
        getData: jest.fn(() => ''),
    };
    const evt = new window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(evt, 'clipboardData', { value: clipboardData });
    return evt;
}

function dispatchPasteInTextarea(items: ClipboardItemStub[], files: File[]) {
    const evt = makePasteEvent(items, files);
    lastPasteEvent = evt;
    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
        textarea.dispatchEvent(evt);
    });
}

function dispatchPasteInQuill(items: ClipboardItemStub[], files: File[]) {
    const evt = makePasteEvent(items, files);
    lastPasteEvent = evt;
    const ql = container.querySelector('.ql-editor') as HTMLElement;
    act(() => {
        ql.dispatchEvent(evt);
    });
}

// ============================================================
// Upload response queue — FIFO, resolved/rejected explicitly by steps
// ============================================================
let uploadQueue: Array<{ type: 'resolve'; tempURL: string } | { type: 'reject'; message: string }> = [];
let pendingUploads: Array<{ resolve: (v: any) => void; reject: (e: any) => void }> = [];
let resolveTempURLs: string[] = [];

function resetUploadMock() {
    uploadQueue = [];
    pendingUploads = [];
    resolveTempURLs = [];
    mockUploadImage.mockImplementation(() => {
        const response = uploadQueue.shift() || { type: 'resolve', tempURL: 'https://cloud.example/c.png' };
        return new Promise((resolve, reject) => {
            pendingUploads.push({
                resolve: (v: any) => {
                    if (response.type === 'resolve') resolve(v);
                    else reject(new Error((response as any).message));
                },
                reject,
            });
        });
    });
}

async function resolveNextUpload() {
    const tempURL = resolveTempURLs.shift() || 'https://cloud.example/c.png';
    const p = pendingUploads.shift();
    if (!p) throw new Error('No pending upload to resolve');
    await act(async () => {
        p.resolve({ fileID: 'f', tempURL });
        await Promise.resolve();
    });
}

async function rejectNextUpload(message: string) {
    const p = pendingUploads.shift();
    if (!p) throw new Error('No pending upload to reject');
    await act(async () => {
        p.reject(new Error(message));
        await Promise.resolve();
    });
}

function getMarkdownContent(): string {
    return (container.querySelector('textarea') as HTMLTextAreaElement)?.value || '';
}

function getQuillHtml(): string {
    return container.querySelector('.ql-editor')?.innerHTML || '';
}

function getUploadButton(): HTMLElement | null {
    return container.querySelector('.ant-btn-loading');
}

const unescapeNewlines = (s: string) => s.replace(/\\n/g, '\n');

// ============================================================
// Step handler functions (module scope — registered per scenario)
// ============================================================
let clipboardItems: ClipboardItemStub[] = [];
let clipboardFiles: File[] = [];

function handleOpenEditor() { /* username captured, nothing to do */ }
function handleEmptyContent() { /* harness starts empty */ }
function handleMarkdownMode() { renderEditor('markdown'); }
function handleHtmlMode() { renderEditor('html'); }

function handleImageFile(name: string, type: string) {
    clipboardItems = [imageItem(makeFile(name, type))];
    clipboardFiles = [makeFile(name, type)];
}

function handleBigImageFile(name: string, size: string) {
    installCompressStubs();
    clipboardItems = [imageItem(makeFile(name, 'image/png', Number(size)))];
    clipboardFiles = [makeFile(name, 'image/png', Number(size))];
}

function handlePlainText(_text: string) {
    clipboardItems = [{ kind: 'string', type: 'text/plain', getAsFile: () => null }];
    clipboardFiles = [];
}

function handleNonImageFile(name: string, type: string) {
    clipboardItems = [imageItem(makeFile(name, type))];
    clipboardFiles = [makeFile(name, type)];
}

function handleTwoImages(one: string, two: string) {
    clipboardItems = [imageItem(makeFile(one, 'image/png')), imageItem(makeFile(two, 'image/png'))];
    clipboardFiles = [makeFile(one, 'image/png'), makeFile(two, 'image/png')];
}

function handleResolve(url: string) {
    resolveTempURLs.push(url);
    uploadQueue.push({ type: 'resolve', tempURL: url });
}

function handleReject(message: string) {
    uploadQueue.push({ type: 'reject', message });
}

function handlePasteTextarea() {
    dispatchPasteInTextarea(clipboardItems, clipboardFiles);
}

function handlePasteQuill() {
    dispatchPasteInQuill(clipboardItems, clipboardFiles);
}

function handlePastePrevented() {
    expect(lastPasteEvent?.defaultPrevented).toBe(true);
}

function handlePasteNotPrevented() {
    expect(lastPasteEvent?.defaultPrevented).toBe(false);
}

async function handleUploadingTrueThenFalse() {
    await waitFor(() => expect(getUploadButton()).not.toBeNull());
    await resolveNextUpload();
    await waitFor(() => expect(getUploadButton()).toBeNull());
}

function handleUploadingStaysFalse() {
    expect(getUploadButton()).toBeNull();
}

async function handleUploadingReturnsFalse() {
    await waitFor(() => expect(getUploadButton()).toBeNull());
}

async function handleContentContains(expected: string) {
    const target = unescapeNewlines(expected);
    await waitFor(() => expect(getMarkdownContent()).toContain(target));
}

async function handleContentContainsAfterResolve() {
    await resolveNextUpload();
    await waitFor(() => expect(getMarkdownContent()).toContain('\n![image](https://cloud.example/two.png)\n'));
}

function handleHtmlContentContains(expected: string) {
    // feature step text keeps literal \" escapes — unescape them first
    const unescaped = expected.replace(/\\"/g, '"');
    const src = unescaped.match(/src="([^"]+)"/)?.[1];
    expect(src).toBeTruthy();
    const html = getQuillHtml();
    expect(html).toContain('<img');
    expect(html).toContain(`src="${src}"`);
}

async function handleErrorShown(message: string) {
    await rejectNextUpload(message);
    await waitFor(() => expect(mockMessageError).toHaveBeenCalledWith(message));
}

function handleContentStaysEmpty() {
    expect(getMarkdownContent()).toBe('');
}

async function handleCompressApplied() {
    await waitFor(() => expect(mockUploadImage).toHaveBeenCalled());
    const uploaded = mockUploadImage.mock.calls[0][0] as File;
    expect(uploaded.type).toBe('image/jpeg');
}

function handleUploadedFileSize() {
    const uploaded = mockUploadImage.mock.calls[0][0] as File;
    expect(uploaded.size).toBeLessThanOrEqual(300 * 1024);
}

function handleUploadNotCalled() {
    expect(mockUploadImage).not.toHaveBeenCalled();
}

async function handleUploadCalledTwice() {
    await waitFor(() => expect(mockUploadImage).toHaveBeenCalledTimes(1));
    await resolveNextUpload();
    await waitFor(() => expect(mockUploadImage).toHaveBeenCalledTimes(2));
}

function handleBothImagesPresent() {
    const content = getMarkdownContent();
    expect(content).toContain('\n![image](https://cloud.example/one.png)\n');
    expect(content).toContain('\n![image](https://cloud.example/two.png)\n');
}

function handleToolbarImageSelect(name: string, type: string) {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = makeFile(name, type);
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    act(() => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

defineFeature(feature, (test) => {
    beforeEach(() => {
        jest.clearAllMocks();
        resetUploadMock();
        clipboardItems = [];
        clipboardFiles = [];
        lastPasteEvent = null;
        cleanup();
        restoreCompressStubs();
    });

    // Scenario 1
    test('Pasting an image in markdown mode inserts markdown image syntax', ({ given, and, when, then }) => {
        given(/^the forum editor is opened with username "([^"]+)"$/, handleOpenEditor);
        and(/^the editor has empty content$/, handleEmptyContent);
        given(/^the editor is in markdown mode$/, handleMarkdownMode);
        and(/^the clipboard contains an image file named "([^"]+)" with type "([^"]+)"$/, handleImageFile);
        and(/^ForumService\.uploadImage resolves with tempURL "([^"]+)"$/, handleResolve);
        when(/^the user presses Ctrl\+V inside the textarea$/, handlePasteTextarea);
        then(/^the paste event is prevented$/, handlePastePrevented);
        and(/^uploading state becomes true then false$/, handleUploadingTrueThenFalse);
        and(/^the editor content contains "([^"]+)"$/, handleContentContains);
    });

    // Scenario 2
    test('Pasting an image in html mode inserts an img tag', ({ given, and, when, then }) => {
        given(/^the forum editor is opened with username "([^"]+)"$/, handleOpenEditor);
        and(/^the editor has empty content$/, handleEmptyContent);
        given(/^the editor is in html mode \(ReactQuill\)$/, handleHtmlMode);
        and(/^the clipboard contains an image file named "([^"]+)" with type "([^"]+)"$/, handleImageFile);
        and(/^ForumService\.uploadImage resolves with tempURL "([^"]+)"$/, handleResolve);
        when(/^the user presses Ctrl\+V inside the ReactQuill editor$/, handlePasteQuill);
        then(/^the paste event is prevented$/, handlePastePrevented);
        and(/^uploading state becomes true then false$/, handleUploadingTrueThenFalse);
        and(/^the editor html content contains "(.+)"$/, handleHtmlContentContains);
    });

    // Scenario 3
    test('Pasting an image larger than 300KB auto-compresses it before upload', ({ given, and, when, then }) => {
        given(/^the forum editor is opened with username "([^"]+)"$/, handleOpenEditor);
        and(/^the editor has empty content$/, handleEmptyContent);
        given(/^the editor is in markdown mode$/, handleMarkdownMode);
        and(/^the clipboard contains an image file named "([^"]+)" with size (\d+) bytes$/, handleBigImageFile);
        when(/^the user presses Ctrl\+V inside the textarea$/, handlePasteTextarea);
        then(/^compressImage is applied to the pasted file$/, handleCompressApplied);
        and(/^ForumService\.uploadImage is called with a file whose size is less than or equal to 300KB$/, handleUploadedFileSize);
        and(/^the editor content contains "([^"]+)"$/, async (expected: string) => {
            await resolveNextUpload();
            handleContentContains(expected);
            restoreCompressStubs();
        });
    });

    // Scenario 4
    test('Pasting plain text is not intercepted and does not trigger upload', ({ given, and, when, then }) => {
        given(/^the forum editor is opened with username "([^"]+)"$/, handleOpenEditor);
        and(/^the editor has empty content$/, handleEmptyContent);
        given(/^the editor is in markdown mode$/, handleMarkdownMode);
        and(/^the clipboard contains only plain text "([^"]+)"$/, handlePlainText);
        when(/^the user presses Ctrl\+V inside the textarea$/, handlePasteTextarea);
        then(/^the paste event is not prevented$/, handlePasteNotPrevented);
        and(/^uploading state stays false$/, handleUploadingStaysFalse);
        and(/^ForumService\.uploadImage is not called$/, handleUploadNotCalled);
    });

    // Scenario 5
    test('Pasting a non-image file is ignored without upload', ({ given, and, when, then }) => {
        given(/^the forum editor is opened with username "([^"]+)"$/, handleOpenEditor);
        and(/^the editor has empty content$/, handleEmptyContent);
        given(/^the editor is in markdown mode$/, handleMarkdownMode);
        and(/^the clipboard contains a file named "([^"]+)" with type "([^"]+)"$/, handleNonImageFile);
        when(/^the user presses Ctrl\+V inside the textarea$/, handlePasteTextarea);
        then(/^the paste event is not prevented$/, handlePasteNotPrevented);
        and(/^uploading state stays false$/, handleUploadingStaysFalse);
        and(/^ForumService\.uploadImage is not called$/, handleUploadNotCalled);
    });

    // Scenario 6
    test('Upload failure shows an error and leaves content unchanged', ({ given, and, when, then }) => {
        given(/^the forum editor is opened with username "([^"]+)"$/, handleOpenEditor);
        and(/^the editor has empty content$/, handleEmptyContent);
        given(/^the editor is in markdown mode$/, handleMarkdownMode);
        and(/^the clipboard contains an image file named "([^"]+)" with type "([^"]+)"$/, handleImageFile);
        and(/^ForumService\.uploadImage rejects with message "([^"]+)"$/, handleReject);
        when(/^the user presses Ctrl\+V inside the textarea$/, handlePasteTextarea);
        then(/^an error message "([^"]+)" is shown$/, handleErrorShown);
        and(/^the editor content stays empty$/, handleContentStaysEmpty);
        and(/^uploading state returns to false$/, handleUploadingReturnsFalse);
    });

    // Scenario 7
    test('Pasting multiple images uploads each in sequence', ({ given, and, when, then }) => {
        given(/^the forum editor is opened with username "([^"]+)"$/, handleOpenEditor);
        and(/^the editor has empty content$/, handleEmptyContent);
        given(/^the editor is in markdown mode$/, handleMarkdownMode);
        and(/^the clipboard contains image files "([^"]+)" and "([^"]+)"$/, handleTwoImages);
        and(/^ForumService\.uploadImage resolves with tempURL "([^"]+)"$/, handleResolve);
        and(/^ForumService\.uploadImage resolves with tempURL "([^"]+)"$/, handleResolve);
        when(/^the user presses Ctrl\+V inside the textarea$/, handlePasteTextarea);
        then(/^ForumService\.uploadImage is called twice$/, handleUploadCalledTwice);
        and(/^the editor content contains "([^"]+)"$/, handleContentContains);
        and(/^the editor content contains "([^"]+)"$/, handleContentContainsAfterResolve);
        and(/^both uploaded images are present in the final content$/, handleBothImagesPresent);
    });

    // Scenario 8
    test('Uploading an image via the toolbar image button inserts markdown image syntax', ({ given, and, when, then }) => {
        given(/^the forum editor is opened with username "([^"]+)"$/, handleOpenEditor);
        and(/^the editor has empty content$/, handleEmptyContent);
        given(/^the editor is in markdown mode$/, handleMarkdownMode);
        and(/^ForumService\.uploadImage resolves with tempURL "([^"]+)"$/, handleResolve);
        when(/^the user selects an image file named "([^"]+)" with type "([^"]+)" via the toolbar image button$/, handleToolbarImageSelect);
        then(/^uploading state becomes true then false$/, handleUploadingTrueThenFalse);
        and(/^the editor content contains "([^"]+)"$/, handleContentContains);
    });
});
