import { useEffect } from 'react';
import type { MutableRefObject } from 'react';
import type Quill from 'quill';
import { isPasteEventLike } from './useEditorUpload';
import type { PasteEventLike } from './useEditorUpload';

interface QuillRefLike {
    current: { getEditor: () => Quill } | null;
}

/**
 * html 模式：监听 Quill 编辑器根节点的原生 paste 事件（React 事件无法覆盖 ReactQuill 内部 DOM）。
 * 用 capture 阶段注册，确保先于 Quill 内部 paste 监听执行并 preventDefault，避免 Quill 处理剪贴板文件。
 * onPaste 由调用方传入（每轮 render 重建），加入依赖数组避免 stale closure。
 */
export function useQuillPasteListener(
    quillRef: MutableRefObject<{ getEditor: () => Quill } | null>,
    contentType: 'markdown' | 'html',
    onPaste: (e: PasteEventLike) => void,
) {
    useEffect(() => {
        if (contentType !== 'html' || !quillRef.current) return;
        const root = quillRef.current.getEditor().root as HTMLElement;
        if (!root) return;
        const handler = (e: ClipboardEvent) => {
            if (isPasteEventLike(e)) {
                onPaste(e);
            }
        };
        root.addEventListener('paste', handler, true);
        return () => {
            root.removeEventListener('paste', handler, true);
        };
    }, [contentType, onPaste, quillRef]);
}
