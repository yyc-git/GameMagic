import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Checkbox } from 'antd';
import { useAppSelector } from '../store/hooks';
import { useMessage } from '../hooks/useAntdStatic';
import { ForumEditor } from '../components/editor/ForumEditor';
import * as ForumService from '../api/forumService';
import { autoTranslate, getTranslationWarningText } from '../api/translateService';
import { isAdmin } from '../constants';
import { canSetPriority, resolveCreatePriority } from '../utils/postPriority';
import type { QaStatus, HelpStatus, PostPriority } from '../types';
import { useForumI18n, t, ForumLanguageKey } from '../i18n/useForumI18n';
import './PostNewPage.scss';

export function PostNewPage() {
    const message = useMessage();
    const { currentLang } = useForumI18n();
    const { isLoggedIn, username, loading: authLoading } = useAppSelector((state) => state.auth);
    const tags = useAppSelector((state) => state.forum.tags.toArray());
    const navigate = useNavigate();

    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [selectedTagId, setSelectedTagId] = useState('');
    const [qaStatus, setQaStatus] = useState<QaStatus>(null);
    const [helpStatus, setHelpStatus] = useState<HelpStatus>(null);
    const [priority, setPriority] = useState<PostPriority>('low');
    const [submitting, setSubmitting] = useState(false);
    const [contentType, setContentType] = useState<'markdown' | 'html'>('markdown');
    const [clearCommentsOnEdit, setClearCommentsOnEdit] = useState(false);

    useEffect(() => {
        if (authLoading) return;
        if (!isLoggedIn) {
            message.warning(t(ForumLanguageKey.LoginRequired));
            navigate('/login');
        }
    }, [authLoading, isLoggedIn, navigate, message]);

    const handleTagChange = (tagId: string) => {
        setSelectedTagId(tagId);
        const tag = tags.find((t) => t._id === tagId);
        if (tag?.name === '问答') {
            setQaStatus('open');
        } else {
            setQaStatus(null);
        }
        if (tag?.name === '求助') {
            setHelpStatus('unsolved');
        } else {
            setHelpStatus(null);
        }
    };

    const handleSubmit = async () => {
        if (!title.trim()) {
            message.warning(t(ForumLanguageKey.EditorTitle));
            return;
        }
        if (!selectedTagId) {
            message.warning(t(ForumLanguageKey.Uncategorized));
            return;
        }
        if (!content.trim()) {
            message.warning(t(ForumLanguageKey.EditorContent));
            return;
        }

        // Normalize line breaks: single \n → \n\n (paragraph breaks)
        const normalizedContent = content.trim()
            .replace(/\n/g, '\n\n')
            .replace(/\n{3,}/g, '\n\n');

        const selectedTag = tags.find((t) => t._id === selectedTagId);
        const isBug = selectedTag?.name === 'bug';
        const isSuggestion = selectedTag?.name === '建议';
        const bugStatus = isBug ? 'open' as const : null;
        const suggestionStatus = isSuggestion ? 'not-adopted' as const : null;

        setSubmitting(true);
        try {
            // 自动翻译（B3: detectLanguage 独立于翻译服务，失败不阻塞发帖）
            const translation = await autoTranslate(title.trim(), normalizedContent).catch(() => undefined);

            const post = await ForumService.createPost({
                title: title.trim(),
                content: normalizedContent,
                tagId: selectedTagId,
                bugStatus: bugStatus,
                qaStatus: qaStatus,
                suggestionStatus: suggestionStatus,
                helpStatus: helpStatus,
                priority: resolveCreatePriority(selectedTag?.name, username || '', priority),
                contentType,
                clearCommentsOnEdit,
                // B3: contentLang 始终传入，不依赖翻译服务可用性；
                // 取内容本身检测出的语言（autoTranslate 内部 detectLanguage），而非 UI 语言
                contentLang: translation?.contentLang ?? currentLang,
                // 翻译字段（翻译失败时为 undefined，透传时被条件跳过）
                ...(translation?.titleEn !== undefined && { titleEn: translation.titleEn }),
                ...(translation?.contentEn !== undefined && { contentEn: translation.contentEn }),
                // contentPreviewEn 由 createPost 内部自动生成（B6）
            }, username || '');

            message.success(t(ForumLanguageKey.SuccessCreated));
            const translationWarning = getTranslationWarningText(translation?.translationError);
            if (translationWarning) message.warning(translationWarning);
            navigate(`/post/${post._id}`);
        } catch (_e) {
            console.warn('Failed to create post:', _e);
            message.error(t(ForumLanguageKey.FailedToCreate));
        } finally {
            setSubmitting(false);
        }
    };

    const selectedTag = tags.find((t) => t._id === selectedTagId);
    const showQaStatus = selectedTag?.name === '问答';
    const showHelpStatus = selectedTag?.name === '求助';
    const showPriority = canSetPriority(selectedTag?.name, username || '');

    return (
        <div className="post-new-page">
            <h2 className="post-new-title">{t(ForumLanguageKey.CreatePost)}</h2>
            <form>
            <ForumEditor
                title={title}
                content={content}
                tags={tags}
                selectedTagId={selectedTagId}
                username={username || ''}
                qaStatus={qaStatus}
                showQaStatus={showQaStatus}
                helpStatus={helpStatus}
                showHelpStatus={showHelpStatus}
                priority={priority}
                showPriority={showPriority}
                contentType={contentType}
                onContentTypeChange={setContentType}
                onTitleChange={setTitle}
                onContentChange={setContent}
                onTagChange={handleTagChange}
                onQaStatusChange={setQaStatus}
                onHelpStatusChange={setHelpStatus}
                onPriorityChange={setPriority}
            />

            <div className="post-new-actions">
                {isAdmin(username || '') && (
                    <div className="post-new-clear-comments">
                        <Checkbox
                            checked={clearCommentsOnEdit}
                            onChange={(e) => setClearCommentsOnEdit(e.target.checked)}
                        >
                            {t(ForumLanguageKey.ClearCommentsOnEdit)}
                        </Checkbox>
                    </div>
                )}
                <Button onClick={() => navigate(-1)}>{t(ForumLanguageKey.Cancel)}</Button>
                <Button
                    type="primary"
                    onClick={handleSubmit}
                    loading={submitting}
                    disabled={!title.trim() || !selectedTagId || !content.trim()}
                >
                    {t(ForumLanguageKey.Submit)}
                </Button>
            </div>
            </form>
        </div>
    );
}
