import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Tag } from 'antd';
import { EyeOutlined, MessageOutlined, PushpinOutlined, StarOutlined, BugOutlined, LikeOutlined, QuestionCircleOutlined, CheckCircleOutlined, MinusCircleOutlined, ClockCircleOutlined } from '@ant-design/icons';
import type { ForumPost } from '../../types';
import { timeAgo } from '../../utils/time';
import { t, ForumLanguageKey } from '../../i18n/useForumI18n';
import { translateTagName } from '../../i18n/index';
import { isAdmin, getAdminDisplayName } from '../../constants';
import { AdminIcon } from '../common/AdminIcon';
import { selectLocalized } from '../../utils/bilingual';
import { getPriorityColor, getPriorityLabel } from '../../utils/priority';
import { DISCUSSION_TAG_NAME, resolveDiscussionStatus } from '../../utils/discussionStatus';
import { getTranslatedUsername } from '../../utils/userDisplay';

import './PostCard.scss';

interface PostCardProps {
    post: ForumPost;
    currentLang: 'zh' | 'en';
}

export function PostCard({ post, currentLang }: PostCardProps) {
    const navigate = useNavigate();

    // 异步获取翻译后的作者名
    const [translatedAuthorName, setTranslatedAuthorName] = useState<string | null>(null);
    useEffect(() => {
        let cancelled = false;
        getTranslatedUsername(post.authorName, currentLang).then(name => {
            if (!cancelled) setTranslatedAuthorName(name);
        });
        return () => { cancelled = true; };
    }, [post.authorName, currentLang]);

    const displayAuthorName = translatedAuthorName || post.authorName;
    const ds = resolveDiscussionStatus(post);

    return (
        <div className="post-card" onClick={() => navigate(`/post/${post._id}`)}>
            <div className="post-card-main">
                <div className="post-card-title-row">
                    {post.isPinned && (
                        <PushpinOutlined className="post-icon-pinned" title={t(ForumLanguageKey.PostPinned)} />
                    )}
                    {post.isEssence && (
                        <StarOutlined className="post-icon-essence" title={t(ForumLanguageKey.PostEssence)} />
                    )}
                    {post.bugStatus === 'open' && (
                        <BugOutlined className="post-icon-bug-open" title={t(ForumLanguageKey.BugReport)} />
                    )}
                    {post.bugStatus === 'closed' && (
                        <BugOutlined className="post-icon-bug-closed" title={t(ForumLanguageKey.BugFixed)} />
                    )}
                    {post.bugStatus === 'not-exist' && (
                        <BugOutlined className="post-icon-bug-not-exist" title={t(ForumLanguageKey.BugNotExist)} />
                    )}
                    {post.bugStatus === 'cannot-reproduce' && (
                        <BugOutlined className="post-icon-bug-cannot-reproduce" title={t(ForumLanguageKey.BugCannotReproduce)} />
                    )}
                    {post.bugStatus === 'unclear' && (
                        <BugOutlined className="post-icon-bug-unclear" title={t(ForumLanguageKey.BugUnclear)} />
                    )}
                    {post.bugStatus === 'not-a-bug' && (
                        <BugOutlined className="post-icon-bug-not-a-bug" title={t(ForumLanguageKey.BugNotABug)} />
                    )}
                    {post.tagName === '问答' && post.qaStatus === 'open' && (
                        <QuestionCircleOutlined className="post-icon-qa-open" title={t(ForumLanguageKey.QAOpen)} />
                    )}
                    {post.tagName === '问答' && post.qaStatus === 'resolved' && (
                        <QuestionCircleOutlined className="post-icon-qa-resolved" title={t(ForumLanguageKey.QAResolved)} />
                    )}
                    {post.tagName === '建议' && post.suggestionStatus === 'adopted' && (
                        <LikeOutlined className="post-icon-suggestion-adopted" title={t(ForumLanguageKey.SuggestionAdopted)} />
                    )}
                    {post.tagName === '建议' && post.suggestionStatus === 'not-adopted' && (
                        <ClockCircleOutlined className="post-icon-suggestion-pending-review" title={t(ForumLanguageKey.SuggestionNotAdopted)} />
                    )}
                    {post.tagName === '建议' && post.suggestionStatus === 'rejected' && (
                        <MinusCircleOutlined className="post-icon-suggestion-rejected" title={t(ForumLanguageKey.SuggestionRejected)} />
                    )}
                    {post.tagName === '建议' && post.suggestionStatus === 'in-progress' && (
                        <ClockCircleOutlined className="post-icon-suggestion-in-progress" title={t(ForumLanguageKey.SuggestionInProgress)} />
                    )}
                    {post.tagName === '求助' && post.helpStatus === 'solved' && (
                        <CheckCircleOutlined className="post-icon-help-solved" title={t(ForumLanguageKey.HelpSolved)} />
                    )}
                    {post.tagName === '求助' && post.helpStatus === 'unsolved' && (
                        <QuestionCircleOutlined className="post-icon-help-unsolved" title={t(ForumLanguageKey.HelpUnsolved)} />
                    )}
                    {post.tagName === DISCUSSION_TAG_NAME && (
                        <Tag
                            className="post-discussion-status-tag"
                            color={ds === 'closed' ? 'default' : 'success'}
                            icon={ds === 'closed' ? <CheckCircleOutlined /> : <ClockCircleOutlined />}
                        >
                            {ds === 'closed'
                                ? t(ForumLanguageKey.DiscussionClosed)
                                : t(ForumLanguageKey.DiscussionOpen)}
                        </Tag>
                    )}
                    {/* 优先级标签：仅建议/Bug 分区显示 */}
                    {['建议', 'bug'].includes(post.tagName) && post.priority && (
                        <span className={`post-priority-badge post-priority-${post.priority}`}>
                            <Tag color={getPriorityColor(post.priority)} className="post-priority-tag">
                                {getPriorityLabel(post.priority)}
                            </Tag>
                        </span>
                    )}
                    <h3 className="post-card-title">{selectLocalized(post, currentLang, 'title')}</h3>
                </div>
                <p className="post-card-preview">{selectLocalized(post, currentLang, 'contentPreview') || t(ForumLanguageKey.ContentPreviewEmpty)}</p>
                <div className="post-card-meta">
                    <span className="post-card-tag">
                        <Tag color={post.tagName ? undefined : 'default'}>{post.tagName ? translateTagName(post.tagName, currentLang) : t(ForumLanguageKey.Uncategorized)}</Tag>
                    </span>
                    <span className="post-card-author">{isAdmin(post.authorName) ? <><AdminIcon username={post.authorName} /> {getAdminDisplayName(post.authorName, currentLang)}</> : displayAuthorName}</span>
                    <span className="post-card-time">{timeAgo(post.createdAt)}</span>
                    <span className="post-card-separator">·</span>
                    <span className="post-card-stat">
                        <EyeOutlined /> {post.viewCount || 0}
                    </span>
                    <span className="post-card-stat">
                        <MessageOutlined /> {post.commentCount || 0}
                    </span>
                    <span className="post-card-stat">
                        <LikeOutlined /> {post.likeCount || 0}
                    </span>
                </div>
            </div>
        </div>
    );
}
