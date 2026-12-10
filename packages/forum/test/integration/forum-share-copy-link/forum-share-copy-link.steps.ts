/**
 * Integration tests for Forum Share → Copy Link.
 *
 * Regression bug: 移动端分享 → 复制链接报「加载失败」。
 * Change: 2026-08-05-forum-share-copy-link
 *
 * Tests the REAL copyText util (src/utils/copyText.ts) directly — no business-logic mocks.
 * Only the jsdom browser globals it depends on (navigator.clipboard, document.execCommand)
 * are injected via Object.defineProperty to simulate desktop / mobile WebView environments.
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import { copyText, type ClipboardLike } from '../../../src/utils/copyText';

const feature = loadFeature('test/integration/forum-share-copy-link/forum-share-copy-link.feature');

// ============================================================
// Browser-environment injection (NOT business-logic mocks)
// copyText reads navigator/document at call time, so we can
// swap the globals per scenario.
// ============================================================

let clipboardMock: ClipboardLike | null = null;
let execCommandSpy: jest.Mock | null = null;
let capturedTextareaValue: string | null = null;

function setClipboard(value: ClipboardLike | undefined) {
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value,
    });
}

function setDocumentExecCommand(value: jest.Mock | undefined) {
    Object.defineProperty(document, 'execCommand', {
        configurable: true,
        writable: true,
        value,
    });
}

function installClipboardResolves() {
    const writeText = jest.fn().mockResolvedValue(undefined);
    clipboardMock = { writeText };
    setClipboard(clipboardMock);
}

function installClipboardRejects() {
    const writeText = jest.fn().mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    clipboardMock = { writeText };
    setClipboard(clipboardMock);
}

function installExecCommand(returns: boolean) {
    execCommandSpy = jest.fn((commandId: string) => {
        if (commandId === 'copy') {
            const textarea = document.querySelector('textarea');
            capturedTextareaValue = textarea ? (textarea as HTMLTextAreaElement).value : null;
        }
        return returns;
    });
    setDocumentExecCommand(execCommandSpy);
}

function resetEnvironment() {
    setClipboard(undefined);
    clipboardMock = null;
    setDocumentExecCommand(undefined);
    execCommandSpy = null;
    capturedTextareaValue = null;
}

beforeEach(() => {
    resetEnvironment();
});

afterEach(() => {
    resetEnvironment();
});

let copyResult: boolean | undefined;

defineFeature(feature, (test) => {
    test('Clipboard API is available and copies the link successfully', ({ given, when, then, and }) => {
        given(/^navigator\.clipboard\.writeText is available and resolves$/, () => {
            installClipboardResolves();
        });

        when(/^copyText is called with "([^"]+)"$/, async (url: string) => {
            copyResult = await copyText(url);
        });

        then(/^the copy returns true$/, () => {
            expect(copyResult).toBe(true);
        });

        and(/^navigator\.clipboard\.writeText was called with "([^"]+)"$/, (url: string) => {
            expect(clipboardMock?.writeText).toHaveBeenCalledWith(url);
        });

        and(/^document\.execCommand was not called$/, () => {
            expect(execCommandSpy).toBeNull();
        });
    });

    test('navigator.clipboard is undefined falls back to execCommand', ({ given, and, when, then }) => {
        given(/^navigator\.clipboard is undefined$/, () => {
            setClipboard(undefined);
        });

        and(/^document\.execCommand copies successfully$/, () => {
            installExecCommand(true);
        });

        when(/^copyText is called with "([^"]+)"$/, async (url: string) => {
            copyResult = await copyText(url);
        });

        then(/^the copy returns true$/, () => {
            expect(copyResult).toBe(true);
        });

        and(/^document\.execCommand was called with "copy"$/, () => {
            expect(execCommandSpy).toHaveBeenCalledWith('copy');
        });

        and(/^the fallback textarea contained "([^"]+)"$/, (url: string) => {
            expect(capturedTextareaValue).toBe(url);
        });
    });

    test('Clipboard API rejects falls back to execCommand', ({ given, and, when, then }) => {
        given(/^navigator\.clipboard\.writeText rejects with NotAllowedError$/, () => {
            installClipboardRejects();
        });

        and(/^document\.execCommand copies successfully$/, () => {
            installExecCommand(true);
        });

        when(/^copyText is called with "([^"]+)"$/, async (url: string) => {
            copyResult = await copyText(url);
        });

        then(/^the copy returns true$/, () => {
            expect(copyResult).toBe(true);
        });

        and(/^document\.execCommand was called with "copy"$/, () => {
            expect(execCommandSpy).toHaveBeenCalledWith('copy');
        });

        and(/^the fallback textarea contained "([^"]+)"$/, (url: string) => {
            expect(capturedTextareaValue).toBe(url);
        });
    });

    test('both clipboard and execCommand fail returns failure', ({ given, and, when, then }) => {
        given(/^navigator\.clipboard\.writeText rejects with NotAllowedError$/, () => {
            installClipboardRejects();
        });

        and(/^document\.execCommand returns false$/, () => {
            installExecCommand(false);
        });

        when(/^copyText is called with "([^"]+)"$/, async (url: string) => {
            copyResult = await copyText(url);
        });

        then(/^the copy returns false$/, () => {
            expect(copyResult).toBe(false);
        });
    });
});
