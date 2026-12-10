import React, { useState, useEffect } from 'react';
import { Button, Popconfirm } from 'antd';
import { DeleteOutlined, UserOutlined } from '@ant-design/icons';
import { XMarkdown } from '@ant-design/x-markdown';
import type { ForumComment, ForumPost } from '../../types';
import { useAppSelector } from '../../store/hooks';
import { timeAgo } from '../../utils/time';
import { useForumI18n, t, ForumLanguageKey } from '../../i18n/useForumI18n';
import { isAdmin, getAdminDisplayName } from '../../constants';
import { AdminIcon } from '../common/AdminIcon';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import { selectLocalized, repairTranslatedMarkdown } from '../../utils/bilingual';
import { getTranslatedUsername } from '../../utils/userDisplay';
import './CommentItem.scss';

interface CommentItemProps {
    comment: ForumComment;
    replies?: ForumComment[];
    onReply: (comment: ForumComment) => void;
    onDelete: (id: string) => void;
}

export function CommentItem({ comment, replies, onReply, onDelete }: CommentItemProps) {
    const { currentLang } = useForumI18n();
    const username = useAppSelector((state) => state.auth.username);
    const isAuthor = username === comment.authorName;
    const canDelete = username ? isAdmin(username) : false;
    const contentRef = React.useRef<HTMLDivElement>(null);

    // 异步获取翻译后的用户名
    const [translatedAuthorName, setTranslatedAuthorName] = useState<string | null>(null);
    const [translatedReplyToName, setTranslatedReplyToName] = useState<string | null>(null);
    useEffect(() => {
        let cancelled = false;
        getTranslatedUsername(comment.authorName, currentLang).then(name => {
            if (!cancelled) setTranslatedAuthorName(name);
        });
        if (comment.replyToUserName) {
            getTranslatedUsername(comment.replyToUserName, currentLang).then(name => {
                if (!cancelled) setTranslatedReplyToName(name);
            });
        }
        return () => { cancelled = true; };
    }, [comment.authorName, comment.replyToUserName, currentLang]);

    // 渲染后为所有 <a> 添加 target="_blank"
    React.useEffect(() => {
        if (!contentRef.current) return;
        const links = contentRef.current.querySelectorAll('a');
        links.forEach((link) => {
            if (!link.getAttribute('target')) {
                link.setAttribute('target', '_blank');
                link.setAttribute('rel', 'noopener noreferrer');
            }
        });
    }, [comment.content, comment.contentType]);

    const renderContent = () => {
        const displayContent = selectLocalized(comment as unknown as Partial<ForumPost>, currentLang, 'content');
        if (comment.contentType === 'html') {
            return (
                <div
                    className="comment-html-content"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(displayContent) }}
                />
            );
        }
        return <XMarkdown>{repairTranslatedMarkdown(displayContent)}</XMarkdown>;
    };

    return (
        <div id={"comment-" + comment._id} className={`comment-item ${comment.parentId ? 'comment-reply' : ''}`}>
            <div className="comment-header">
                <span className="comment-avatar">
                    <UserOutlined />
                </span>
                <span className="comment-author">{isAdmin(comment.authorName) ? <><AdminIcon username={comment.authorName} /> {getAdminDisplayName(comment.authorName, currentLang)}</> : (translatedAuthorName || comment.authorName)}</span>
                {comment.replyToUserName && (
                    <span className="comment-reply-to">
                        {t(ForumLanguageKey.CommentReplyLabel)}<strong>@{translatedReplyToName || comment.replyToUserName}</strong>
                    </span>
                )}
                <span className="comment-time">{timeAgo(comment.createdAt)}</span>
            </div>
            <div className="comment-content markdown-content" ref={contentRef}>{renderContent()}</div>
            <div className="comment-actions">
                <Button type="link" size="small" onClick={() => onReply(comment)}>
                    {t(ForumLanguageKey.Reply)}
                </Button>
                {(isAuthor || canDelete) && (
                    <Popconfirm
                        title={t(ForumLanguageKey.ConfirmDeleteComment)}
                        onConfirm={() => { if (comment._id) onDelete(comment._id); }}
                        okText={t(ForumLanguageKey.Delete)}
                        cancelText={t(ForumLanguageKey.Cancel)}
                    >
                        <Button type="link" size="small" danger icon={<DeleteOutlined />}>
                            {t(ForumLanguageKey.Delete)}
                        </Button>
                    </Popconfirm>
                )}
            </div>
            {replies && replies.length > 0 && (
                <div className="comment-replies">
                    {replies.map((reply) => (
                        <CommentItem
                            key={reply._id}
                            comment={reply}
                            replies={(reply as any).children || []}
                            onReply={onReply}
                            onDelete={onDelete}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}
