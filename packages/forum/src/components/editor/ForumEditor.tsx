import React from 'react';
import { Input, Select, Button, Segmented, Modal, Dropdown } from 'antd';
import {
    PictureOutlined,
    LinkOutlined,
    EyeOutlined,
    OrderedListOutlined,
    UnorderedListOutlined,
    BoldOutlined,
    StrikethroughOutlined,
    FontColorsOutlined,
} from '@ant-design/icons';
import type { ForumTag, QaStatus, SuggestionStatus, HelpStatus, PostPriority, BugStatus, DiscussionStatus } from '../../types';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import './ForumEditor.scss';
import { useForumI18n, t, ForumLanguageKey } from '../../i18n/useForumI18n';
import { translateTagName } from '../../i18n/index';
import { useEditorUpload } from '../../hooks/useEditorUpload';
import { isPasteEventLike } from '../../hooks/useEditorUpload';
import { useQuillPasteListener } from '../../hooks/useQuillPasteListener';
import { useEditorPreview } from '../../hooks/useEditorPreview';
import { EmojiPicker } from './EmojiPicker';
import { resolveDiscussionStatus } from '../../utils/discussionStatus';
import { wrapSelection } from '../../utils/markdownSelection';
import { EDITOR_COLOR_PALETTE, createEditorQuillModules } from '../../constants/editorColors';

const { TextArea } = Input;

interface ForumEditorProps {
    title: string;
    content: string;
    tags: ForumTag[];
    selectedTagId: string;
    username: string;
    bugStatus?: BugStatus;
    showBugStatus?: boolean;
    qaStatus?: QaStatus;
    showQaStatus?: boolean;
    suggestionStatus?: SuggestionStatus;
    showSuggestionStatus?: boolean;
    helpStatus?: HelpStatus;
    showHelpStatus?: boolean;
    discussionStatus?: DiscussionStatus;
    showDiscussionStatus?: boolean;
    /** 优先级（仅建议/Bug 分区） */
    priority?: PostPriority;
    showPriority?: boolean;
    onTitleChange: (value: string) => void;
    onContentChange: (value: string) => void;
    onTagChange: (value: string) => void;
    onBugStatusChange?: (value: BugStatus) => void;
    onQaStatusChange?: (value: QaStatus) => void;
    onSuggestionStatusChange?: (value: SuggestionStatus) => void;
    onHelpStatusChange?: (value: HelpStatus) => void;
    onDiscussionStatusChange?: (value: DiscussionStatus) => void;
    /** 优先级变更回调 */
    onPriorityChange?: (value: PostPriority) => void;
    /** 编辑器模式，默认 markdown */
    contentType?: 'markdown' | 'html';
    onContentTypeChange?: (value: 'markdown' | 'html') => void;
}

export function ForumEditor({
    title,
    content,
    tags,
    selectedTagId,
    username,
    bugStatus,
    showBugStatus,
    qaStatus,
    showQaStatus,
    suggestionStatus,
    showSuggestionStatus,
    helpStatus,
    showHelpStatus,
    discussionStatus,
    showDiscussionStatus,
    priority,
    showPriority,
    onTitleChange,
    onContentChange,
    onTagChange,
    onBugStatusChange,
    onQaStatusChange,
    onSuggestionStatusChange,
    onHelpStatusChange,
    onDiscussionStatusChange,
    onPriorityChange,
    contentType = 'markdown',
    onContentTypeChange,
}: ForumEditorProps) {
    const { currentLang } = useForumI18n();
    const textAreaRef = React.useRef(null);
    const quillRef = React.useRef(null);
    const cursorRef = React.useRef(0);
    const selectionRef = React.useRef({ start: 0, end: 0 });
    const selectionTouchedRef = React.useRef(false);
    const quillModules = React.useMemo(() => createEditorQuillModules(), []);
    const upload = useEditorUpload({ content, contentType, onContentChange, username, cursorRef, quillRef });
    const preview = useEditorPreview();

    // html 模式：监听 Quill 编辑器根节点的原生 paste 事件（React 事件无法覆盖 ReactQuill 内部 DOM）。
    // 用 capture 阶段注册，确保先于 Quill 内部 paste 监听执行并 preventDefault，避免 Quill 处理剪贴板文件。
    useQuillPasteListener(quillRef, contentType, upload.handleEditorPaste);

    // 恢复 textarea 焦点和光标位置
    const restoreTextareaFocus = React.useCallback(() => {
        const el = (textAreaRef.current as any);
        const textarea: HTMLTextAreaElement | null =
            el?.nativeElement ?? el?.resizableTextArea?.textArea ?? null;
        if (textarea) {
            textarea.focus();
            textarea.selectionStart = cursorRef.current;
            textarea.selectionEnd = cursorRef.current;
        }
    }, []);

    // 图片上传完成后恢复焦点（uploading: true → false）
    const prevUploading = React.useRef(upload.uploading);
    React.useEffect(() => {
        if (prevUploading.current && !upload.uploading) {
            restoreTextareaFocus();
        }
        prevUploading.current = upload.uploading;
    }, [upload.uploading, restoreTextareaFocus]);

    // Modal 完全关闭后恢复 textarea 焦点和光标位置
    const handleModalAfterClose = React.useCallback(() => {
        restoreTextareaFocus();
    }, [restoreTextareaFocus]);

    const focusTextarea = (selectionStart?: number, selectionEnd?: number) => {
        setTimeout(() => {
            const el = (textAreaRef.current as any);
            const textarea: HTMLTextAreaElement | null =
                el?.nativeElement ?? el?.resizableTextArea?.textArea ?? null;
            if (textarea) {
                const start = selectionStart ?? cursorRef.current;
                const end = selectionEnd ?? cursorRef.current;
                textarea.focus();
                textarea.setSelectionRange(start, end);
            }
        }, 0);
    };

    const handleEmojiSelect = (emoji: string) => {
        if (isHtml && quillRef.current) {
            try {
                const editor = quillRef.current.getEditor();
                const sel = editor.getSelection(true);
                editor.insertText(sel.index, emoji);
                editor.setSelection(sel.index + emoji.length);
            } catch {}
        } else {
            // Markdown mode: insert at cursor position
            const pos = cursorRef.current;
            const newContent = content.slice(0, pos) + emoji + content.slice(pos);
            onContentChange(newContent);
            cursorRef.current = pos + emoji.length;
            focusTextarea();
        }
    };

    const handleQuillChange = (htmlContent: string) => {
        onContentChange(htmlContent);
    };

    const insertMarkdownSyntax = (syntax: string) => {
        const pos = cursorRef.current;
        const newContent = content.slice(0, pos) + syntax + content.slice(pos);
        onContentChange(newContent);
        cursorRef.current = pos + syntax.length;
        focusTextarea();
    };

    const wrapMarkdownSelection = (prefix: string, suffix: string) => {
        const start = selectionTouchedRef.current ? selectionRef.current.start : content.length;
        const end = selectionTouchedRef.current ? selectionRef.current.end : content.length;
        const result = wrapSelection(content, start, end, prefix, suffix);
        onContentChange(result.content);
        cursorRef.current = result.selectionEnd;
        selectionRef.current = { start: result.selectionStart, end: result.selectionEnd };
        selectionTouchedRef.current = true;
        focusTextarea(result.selectionStart, result.selectionEnd);
    };

    const colorMenu = {
        items: EDITOR_COLOR_PALETTE.map((color) => ({
            key: color,
            label: (
                <button
                    type="button"
                    className="forum-editor-color-option"
                    data-color={color}
                    aria-label={color}
                    style={{
                        background: color,
                        width: 18,
                        height: 18,
                        border: 'none',
                        borderRadius: 3,
                        cursor: 'pointer',
                        padding: 0,
                    }}
                />
            ),
        })),
        onClick: ({ key }: { key: string }) => wrapMarkdownSelection(`<span style="color:${key}">`, '</span>'),
    };

    const isHtml = contentType === 'html';
    const hintText = isHtml
        ? t(ForumLanguageKey.WriteRichText)
        : t(ForumLanguageKey.WriteMarkdown);

    return (
        <div className="forum-editor">
            {/* Content type switcher */}
            {onContentTypeChange && (
                <div className="forum-editor-mode-switch">
                    <Segmented
                        value={contentType}
                        onChange={(val) => onContentTypeChange(val as 'markdown' | 'html')}
                        options={[
                            { label: t(ForumLanguageKey.WriteMarkdown), value: 'markdown' },
                            { label: t(ForumLanguageKey.WriteRichText), value: 'html' },
                        ]}
                    />
                </div>
            )}

            <Input
                placeholder={t(ForumLanguageKey.EditorTitle)}
                value={title}
                onChange={(e) => onTitleChange(e.target.value)}
                className="forum-editor-title"
                size="large"
            />

            <div className="forum-editor-tags">
                <Select
                    placeholder={t(ForumLanguageKey.Uncategorized)}
                    value={selectedTagId || undefined}
                    onChange={onTagChange}
                    className="forum-editor-tag-select"
                    options={tags.map((t) => ({
                        value: t._id!,
                        label: translateTagName(t.name, currentLang),
                    }))}
                />

                {showBugStatus && (
                    <Select
                        placeholder={t(ForumLanguageKey.BugStatusTitle)}
                        value={bugStatus || undefined}
                        onChange={(v) => onBugStatusChange?.((v || null) as BugStatus)}
                        className="forum-editor-bug-select"
                        options={[
                            { value: 'open', label: t(ForumLanguageKey.BugReport) },
                            { value: 'closed', label: t(ForumLanguageKey.BugFixed) },
                            { value: 'not-exist', label: t(ForumLanguageKey.BugNotExist) },
                            { value: 'cannot-reproduce', label: t(ForumLanguageKey.BugCannotReproduce) },
                            { value: 'unclear', label: t(ForumLanguageKey.BugUnclear) },
                            { value: 'not-a-bug', label: t(ForumLanguageKey.BugNotABug) },
                        ]}
                        allowClear
                    />
                )}

                {showQaStatus && (
                    <Segmented
                        value={qaStatus ?? undefined}
                        onChange={(v) => onQaStatusChange?.(v as QaStatus)}
                        options={[
                            { label: t(ForumLanguageKey.QAOpenLabel), value: 'open' },
                            { label: t(ForumLanguageKey.QAResolvedLabel), value: 'resolved' },
                        ]}
                    />
                )}
                {showSuggestionStatus && (
                    <Select
                        placeholder={t(ForumLanguageKey.SuggestionStatusTitle)}
                        value={suggestionStatus || undefined}
                        onChange={(v) => onSuggestionStatusChange?.(v || null)}
                        className="forum-editor-bug-select"
                        options={[
                            { value: 'adopted', label: t(ForumLanguageKey.SuggestionAdoptedLabel) },
                            { value: 'not-adopted', label: t(ForumLanguageKey.SuggestionNotAdoptedLabel) },
                            { value: 'rejected', label: t(ForumLanguageKey.SuggestionRejectedLabel) },
                            { value: 'in-progress', label: t(ForumLanguageKey.SuggestionInProgressLabel) },
                        ]}
                    />
                )}
                {showHelpStatus && (
                    <Select
                        placeholder={t(ForumLanguageKey.HelpStatusTitle)}
                        value={helpStatus || undefined}
                        onChange={(v) => onHelpStatusChange?.(v || null)}
                        className="forum-editor-bug-select"
                        options={[
                            { value: 'solved', label: t(ForumLanguageKey.HelpSolvedLabel) },
                            { value: 'unsolved', label: t(ForumLanguageKey.HelpUnsolvedLabel) },
                        ]}
                        allowClear
                    />
                )}

                {showDiscussionStatus && (
                    <Segmented
                        className="forum-editor-discussion-status"
                        value={resolveDiscussionStatus({ discussionStatus })}
                        onChange={(v) => onDiscussionStatusChange?.(v as DiscussionStatus)}
                        options={[
                            { label: t(ForumLanguageKey.DiscussionOpen), value: 'open' },
                            { label: t(ForumLanguageKey.DiscussionClosed), value: 'closed' },
                        ]}
                    />
                )}

                {showPriority && (
                    <Select
                        placeholder={t(ForumLanguageKey.PriorityLabel)}
                        value={priority || 'low'}
                        onChange={(v) => onPriorityChange?.(v as PostPriority)}
                        className="forum-editor-priority-select"
                        options={[
                            { value: 'low', label: t(ForumLanguageKey.PriorityLow) },
                            { value: 'medium', label: t(ForumLanguageKey.PriorityMedium) },
                            { value: 'high', label: t(ForumLanguageKey.PriorityHigh) },
                        ]}
                        style={{ minWidth: 100 }}
                    />
                )}
            </div>

            <div className="forum-editor-toolbar">
                <input
                    ref={upload.fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={upload.handleFileChange}
                />
                <Button
                    icon={<PictureOutlined />}
                    onClick={upload.handleImageUpload}
                    loading={upload.uploading}
                    size="small"
                >
                    {t(ForumLanguageKey.EditorImage)}
                </Button>
                {!isHtml && (
                    <Button
                        icon={<LinkOutlined />}
                        onClick={upload.handleInsertLink}
                        size="small"
                    >
                        {t(ForumLanguageKey.EditorLink)}
                    </Button>
                )}
                {!isHtml && (
                    <Button
                        icon={<EyeOutlined />}
                        onClick={preview.openPreview}
                        size="small"
                    >
                        {t(ForumLanguageKey.EditorPreview)}
                    </Button>
                )}
                {!isHtml && (
                    <>
                        <Button size="small" onClick={() => insertMarkdownSyntax('# ')}>H1</Button>
                        <Button size="small" onClick={() => insertMarkdownSyntax('## ')}>H2</Button>
                        <Button size="small" onClick={() => insertMarkdownSyntax('### ')}>H3</Button>
                        <Button
                            icon={<BoldOutlined />}
                            title={t(ForumLanguageKey.EditorBold)}
                            size="small"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => wrapMarkdownSelection('**', '**')}
                        />
                        <Button
                            icon={<StrikethroughOutlined />}
                            title={t(ForumLanguageKey.EditorStrike)}
                            size="small"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => wrapMarkdownSelection('~~', '~~')}
                        />
                        <Dropdown menu={colorMenu} trigger={['click']}>
                            <Button
                                icon={<FontColorsOutlined />}
                                title={t(ForumLanguageKey.EditorColor)}
                                size="small"
                                onMouseDown={(e) => e.preventDefault()}
                            />
                        </Dropdown>
                        <Button icon={<OrderedListOutlined />} size="small" onClick={() => insertMarkdownSyntax('1. ')} />
                        <Button icon={<UnorderedListOutlined />} size="small" onClick={() => insertMarkdownSyntax('- ')} />
                    </>
                )}
                <EmojiPicker onEmojiSelect={handleEmojiSelect} />
            </div>

            {isHtml ? (
                <div className="forum-editor-quill">
                    <ReactQuill
                        ref={quillRef}
                        value={content}
                        onChange={handleQuillChange}
                        modules={quillModules}
                        placeholder={t(ForumLanguageKey.EditorContent)}
                        theme="snow"
                    />
                </div>
            ) : (
                <TextArea
                    ref={textAreaRef}
                    placeholder={t(ForumLanguageKey.EditorContent)}
                    value={content}
                    onChange={(e) => onContentChange(e.target.value)}
                    onSelect={(e: any) => {
                        cursorRef.current = e.target.selectionStart;
                        selectionRef.current = {
                            start: e.target.selectionStart,
                            end: e.target.selectionEnd,
                        };
                        selectionTouchedRef.current = true;
                    }}
                    onPaste={(e) => {
                        if (isPasteEventLike(e)) {
                            upload.handleEditorPaste(e);
                        }
                    }}
                    className="forum-editor-content"
                    rows={16}
                />
            )}

            <div className="forum-editor-hint">{hintText}</div>

            {/* Markdown 预览弹窗 */}
            <preview.PreviewModal content={content} />

            {/* Markdown 链接插入弹窗 */}
            <Modal
                title={t(ForumLanguageKey.EditorLink)}
                open={upload.linkModalOpen}
                onOk={upload.handleLinkConfirm}
                onCancel={() => upload.setLinkModalOpen(false)}
                afterClose={handleModalAfterClose}
                focusTriggerAfterClose={false}
                okText={t(ForumLanguageKey.EditorLink)}
                cancelText={t(ForumLanguageKey.Cancel)}
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <Input
                        placeholder={t(ForumLanguageKey.EditorLink)}
                        value={upload.linkTitle}
                        onChange={(e) => upload.setLinkTitle(e.target.value)}
                    />
                    <Input
                        placeholder={t(ForumLanguageKey.EditorLink)}
                        value={upload.linkUrl}
                        onChange={(e) => upload.setLinkUrl(e.target.value)}
                    />
                </div>
            </Modal>
        </div>
    );
}
