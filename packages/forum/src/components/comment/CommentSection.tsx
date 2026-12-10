import React, { useMemo } from 'react';
import { Button } from 'antd';
import { useNavigate } from 'react-router-dom';
import { CommentItem } from './CommentItem';
import { CommentForm } from './CommentForm';
import type { ForumComment } from '../../types';
import { buildCommentTree, CommentTreeNode } from '../../utils/commentTree';
import { useForumI18n, t, ForumLanguageKey } from '../../i18n/useForumI18n';

interface CommentSectionProps {
    postId: string;
    comments: ForumComment[];
    isLoggedIn: boolean;
    replyTo: ForumComment | null;
    formRef: React.RefObject<HTMLDivElement | null>;
    onReply: (comment: ForumComment) => void;
    onCancelReply: () => void;
    onSubmit: (content: string, parentId?: string | null, replyToUserId?: string | null, replyToUserName?: string | null, contentEn?: string, contentLang?: 'zh' | 'en') => Promise<void>;
    onDelete: (commentId: string) => void;
}

export function CommentSection({ postId, comments, isLoggedIn, replyTo, formRef, onReply, onCancelReply, onSubmit, onDelete }: CommentSectionProps) {
    useForumI18n();
    const navigate = useNavigate();

    const commentTree: CommentTreeNode[] = useMemo(() => {
        return buildCommentTree(comments);
    }, [comments]);

    return (
        <section className="post-comments">
            <h3 className="post-comments-title">
                {t(ForumLanguageKey.Comments)} ({comments.length})
            </h3>

            {isLoggedIn ? (
                <div ref={formRef}>
                    <CommentForm
                        postId={postId}
                        replyTo={replyTo}
                        onCancelReply={onCancelReply}
                        onSubmit={onSubmit}
                    />
                </div>
            ) : (
                <div className="post-comments-login-hint">
                    <Button type="link" onClick={() => navigate('/login')}>{t(ForumLanguageKey.Login)}</Button>
                    <span>{t(ForumLanguageKey.LoginRequired)}</span>
                </div>
            )}

            <div className="post-comments-list">
                {comments.length === 0 ? (
                    <div className="empty-state" style={{ padding: '24px 0' }}>
                        <p>{t(ForumLanguageKey.NoComments)}</p>
                    </div>
                ) : (
                    commentTree.map((node) => (
                        <CommentItem
                            key={node._id}
                            comment={node}
                            replies={node.children}
                            onReply={onReply}
                            onDelete={onDelete}
                        />
                    ))
                )}
            </div>
        </section>
    );
}
