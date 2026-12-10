import { useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type Quill from 'quill';
import { useMessage } from './useAntdStatic';
import * as ForumService from '../api/forumService';
import { t, ForumLanguageKey } from '../i18n/useForumI18n';

interface UseEditorUploadOptions {
    content: string;
    contentType: 'markdown' | 'html';
    onContentChange: (value: string) => void;
    username: string;
    cursorRef?: MutableRefObject<number>;
    /** ReactQuill 组件实例引用（html 模式插入图片用 insertEmbed） */
    quillRef?: MutableRefObject<{ getEditor: () => Quill } | null>;
}

/** 剪贴板事件兼容类型（React 合成事件与 DOM 原生 ClipboardEvent 均有 clipboardData/preventDefault） */
export interface PasteEventLike {
    clipboardData: DataTransfer | null;
    preventDefault: () => void;
}

/** 类型守卫：判断任意事件是否为可兼容的粘贴事件（DOM ClipboardEvent / React 合成粘贴事件） */
export function isPasteEventLike(e: unknown): e is PasteEventLike {
    return (
        typeof e === 'object' &&
        e !== null &&
        'clipboardData' in e &&
        'preventDefault' in e
    );
}

/** 最大图片大小：300KB */
const MAX_IMAGE_SIZE = 300 * 1024;

/**
 * 用 canvas 压缩图片到目标大小以下（保持宽高比）
 */
async function compressImage(file: File): Promise<File> {
    if (file.size <= MAX_IMAGE_SIZE) return file;

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to load image'));
        image.src = URL.createObjectURL(file);
    });

    let width = img.width;
    let height = img.height;
    // 如果宽或高超过 1920px，先缩放到 1920 以内
    const MAX_DIM = 1920;
    if (width > MAX_DIM || height > MAX_DIM) {
        const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, width, height);

    // 渐进降低 quality 直到 ≤ 300KB 或 quality 低于阈值
    let quality = 0.85;
    const blob = await new Promise<Blob>((resolve, reject) => {
        const tryCompress = () => {
            canvas.toBlob((b) => {
                if (!b) { reject(new Error('Failed to compress image')); return; }
                if (b.size <= MAX_IMAGE_SIZE || quality <= 0.1) {
                    resolve(b);
                } else {
                    quality -= 0.1;
                    canvas.toBlob((b2) => {
                        if (!b2) { reject(new Error('Failed to compress image')); return; }
                        resolve(b2);
                    }, 'image/jpeg', quality);
                }
            }, 'image/jpeg', quality);
        };
        tryCompress();
    });

    // 释放内存
    URL.revokeObjectURL(img.src);

    // 压缩后如果还是大于 300KB，继续缩小尺寸
    if (blob.size > MAX_IMAGE_SIZE && width > 100 && height > 100) {
        const shrinkRatio = Math.sqrt(MAX_IMAGE_SIZE / blob.size) * 0.9;
        const sw = Math.round(width * shrinkRatio);
        const sh = Math.round(height * shrinkRatio);
        canvas.width = sw;
        canvas.height = sh;
        const sctx = canvas.getContext('2d')!;
        sctx.drawImage(img, 0, 0, sw, sh);
        const smallerBlob = await new Promise<Blob>((resolve) => {
            canvas.toBlob((b) => resolve(b || blob), 'image/jpeg', 0.8);
        });
        URL.revokeObjectURL(img.src);
        return new File([smallerBlob], file.name, { type: 'image/jpeg' });
    }

    return new File([blob], file.name, { type: 'image/jpeg' });
}

export function useEditorUpload({
    content,
    contentType,
    onContentChange,
    username,
    cursorRef,
    quillRef,
}: UseEditorUploadOptions) {
    const message = useMessage();
    const fileInputRef = useRef<HTMLInputElement>(null);
    // 保存最新 content，供顺序多图插入时基于最新值增量追加（避免闭包捕获旧值导致替换）
    const contentRef = useRef(content);
    contentRef.current = content;
    const [uploading, setUploading] = useState(false);
    const [linkModalOpen, setLinkModalOpen] = useState(false);
    const [linkTitle, setLinkTitle] = useState('');
    const [linkUrl, setLinkUrl] = useState('');

    const handleImageUpload = () => {
        fileInputRef.current?.click();
    };

    /**
     * 处理单个图片文件：校验 → 压缩 → 上传 → 按 contentType 插入。
     * 工具栏文件选择与剪贴板粘贴共用的核心路径。
     */
    const handleImageFile = async (file: File) => {
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }

        if (!file.type.startsWith('image/')) {
            message.error(t(ForumLanguageKey.EditorImage));
            return;
        }

        // 压缩图片到 300KB 以下
        let processedFile: File;
        try {
            processedFile = await compressImage(file);
        } catch {
            message.error(t(ForumLanguageKey.EditorImage));
            return;
        }

        setUploading(true);
        try {
            const { tempURL } = await ForumService.uploadImage(processedFile, username);

            if (contentType === 'html' && quillRef?.current) {
                // 富文本模式：通过 Quill API 插入，保留 Quill 内部选区
                const editor = quillRef.current.getEditor();
                const sel = editor.getSelection(true);
                const index = sel ? sel.index : editor.getLength();
                editor.insertEmbed(index, 'image', tempURL);
                editor.setSelection(index + 1, 0);
            } else {
                const imgTag = `\n![image](${tempURL})\n`;
                const latest = contentRef.current;
                const pos = cursorRef?.current ?? latest.length;
                const newContent = latest.slice(0, pos) + imgTag + latest.slice(pos);
                onContentChange(newContent);
                contentRef.current = newContent;
                if (cursorRef) {
                    cursorRef.current = pos + imgTag.length;
                }
            }
        } catch (err: any) {
            message.error(err?.message || t(ForumLanguageKey.FailedToCreate));
        } finally {
            setUploading(false);
        }
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await handleImageFile(file);
    };

    /**
     * 编辑器粘贴事件处理：提取剪贴板中的图片文件，逐张顺序上传插入。
     * - 有图片 → preventDefault 拦截默认粘贴，逐张 await 处理
     * - 无图片 → 不拦截，放行默认粘贴
     */
    const handleEditorPaste = async (e: PasteEventLike) => {
        const files: File[] = [];

        const items = e.clipboardData?.items;
        if (items && items.length > 0) {
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item.kind === 'file' && item.type.startsWith('image/')) {
                    const f = item.getAsFile();
                    if (f) files.push(f);
                }
            }
        } else {
            const list = e.clipboardData?.files;
            if (list) {
                for (let i = 0; i < list.length; i++) {
                    const f = list[i];
                    if (f.type.startsWith('image/')) files.push(f);
                }
            }
        }

        if (files.length === 0) return;

        e.preventDefault();

        for (const file of files) {
            await handleImageFile(file);
        }
    };

    const handleInsertLink = () => {
        setLinkModalOpen(true);
        setLinkTitle('');
        setLinkUrl('');
    };

    const handleLinkConfirm = () => {
        if (!linkTitle.trim() || !linkUrl.trim()) {
            message.warning(t(ForumLanguageKey.EditorLink));
            return;
        }
        const markdownLink = `[${linkTitle.trim()}](${linkUrl.trim()})`;
        const pos = cursorRef?.current ?? content.length;
        const newContent = content.slice(0, pos) + markdownLink + content.slice(pos);
        onContentChange(newContent);
        if (cursorRef) {
            cursorRef.current = pos + markdownLink.length;
        }
        setLinkModalOpen(false);
    };

    return {
        fileInputRef,
        uploading,
        handleImageUpload,
        handleFileChange,
        handleEditorPaste,
        linkModalOpen,
        setLinkModalOpen,
        linkTitle,
        setLinkTitle,
        linkUrl,
        setLinkUrl,
        handleInsertLink,
        handleLinkConfirm,
    };
}
