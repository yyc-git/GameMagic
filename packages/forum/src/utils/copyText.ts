/**
 * 复制文本到剪贴板，带移动端 WebView 降级。
 *
 * 优先级：
 * 1. navigator.clipboard.writeText() —— 桌面端 Secure Context（HTTPS/localhost）主流路径
 * 2. 隐藏 <textarea> + document.execCommand('copy') —— 移动端 WebView 广泛支持的兼容方案
 *
 * 两条路径都失败才返回 false（UI 层据此提示「加载失败」）。
 */
export type ClipboardLike = { writeText: (text: string) => Promise<void> };

export async function copyText(text: string): Promise<boolean> {
    if (await tryClipboardApi(text)) {
        return true;
    }
    return tryExecCommandCopy(text);
}

async function tryClipboardApi(text: string): Promise<boolean> {
    try {
        const clipboard = (navigator as Navigator & { clipboard?: ClipboardLike }).clipboard;
        if (clipboard && typeof clipboard.writeText === 'function') {
            await clipboard.writeText(text);
            return true;
        }
    } catch {
        // NotAllowedError / TypeError / 非安全上下文异常 → 降级
    }
    return false;
}

function tryExecCommandCopy(text: string): boolean {
    try {
        if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
            return false;
        }
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        textarea.style.opacity = '0';
        // 避免 iOS 自动缩放
        textarea.style.fontSize = '12pt';

        const selection = document.getSelection();
        const originalRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

        document.body.appendChild(textarea);
        try {
            textarea.focus();
            textarea.select();
            textarea.setSelectionRange(0, text.length);
            return document.execCommand('copy');
        } finally {
            document.body.removeChild(textarea);

            // 恢复用户原有选区（任何路径都确保执行）
            if (originalRange && selection) {
                selection.removeAllRanges();
                selection.addRange(originalRange);
            }
        }
    } catch {
        return false;
    }
}
