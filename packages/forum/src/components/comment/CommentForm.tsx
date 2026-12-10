import React, { useState } from 'react';
import { Button, message } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import { useAppSelector } from '../../store/hooks';
import { useNavigate } from 'react-router-dom';
import type { ForumComment } from '../../types';
import { SimpleEditor } from '../editor/SimpleEditor';
import { useForumI18n, t, ForumLanguageKey } from '../../i18n/useForumI18n';
import { autoTranslate, getTranslationWarningText } from '../../api/translateService';
import './CommentForm.scss';

interface CommentFormProps {
    postId: string;
    replyTo?: ForumComment | null;
    onCancelReply?: () => void;
    onSubmit: (
        content: string,
        parentId?: string | null,
        replyToUserId?: string | null,
        replyToUserName?: string | null,
        contentEn?: string,
        contentLang?: 'zh' | 'en',
    ) => Promise<void>;
}

function truncateContent(text: string, maxLen = 30): string {
    if (text.length <= maxLen) return text;
    return text.slice(0, maxLen) + '...';
}

export function CommentForm({ postId, replyTo, onCancelReply, onSubmit }: CommentFormProps) {
    useForumI18n();
    const { isLoggedIn, username } = useAppSelector((state) => state.auth);
    const navigate = useNavigate();
    const [content, setContent] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [contentType, setContentType] = useState<'markdown' | 'html'>('markdown');

    const handleSubmit = async () => {
        if (!content.trim()) return;
        if (!isLoggedIn) {
            navigate('/login');
            return;
        }
        setSubmitting(true);
        try {
            const translation = await autoTranslate('', content.trim()).catch(() => undefined);
            await onSubmit(
                content.trim(),
                replyTo?._id || null,
                replyTo?.authorId || null,
                replyTo?.authorName || null,
                translation?.contentEn,
                translation?.contentLang,
            );
            const translationWarning = getTranslationWarningText(translation?.translationError);
            if (translationWarning) message.warning(translationWarning);
            setContent('');
        } catch (_e) {
            // error handled by caller
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="comment-form">
            {replyTo && (
                <div className="comment-form-reply-info">
                    <span className="comment-form-reply-label">
                        {t(ForumLanguageKey.ReplyTo)}<strong>@{replyTo.authorName}</strong>
                    </span>
                    {replyTo.content && (
                        <span className="comment-form-reply-preview">
                            「{truncateContent(replyTo.content)}」
                        </span>
                    )}
                    <Button type="link" size="small" onClick={onCancelReply}>
                        {t(ForumLanguageKey.Cancel)}
                    </Button>
                </div>
            )}
            <SimpleEditor
                content={content}
                contentType={contentType}
                username={username || ''}
                onContentChange={setContent}
                onContentTypeChange={setContentType}
            />
            <div className="comment-form-actions">
                <Button
                    type="primary"
                    icon={<SendOutlined />}
                    onClick={handleSubmit}
                    loading={submitting}
                    disabled={!content.trim()}
                >
                    {replyTo ? t(ForumLanguageKey.Reply) : t(ForumLanguageKey.AddComment)}
                </Button>
            </div>
        </div>
    );
}
