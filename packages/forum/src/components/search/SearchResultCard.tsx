import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Tag } from 'antd';
import { MessageOutlined, LikeOutlined } from '@ant-design/icons';
import type { ForumPost } from '../../types';
import { timeAgo } from '../../utils/time';
import { useForumI18n, t, ForumLanguageKey } from '../../i18n/useForumI18n';
import { translateTagName } from '../../i18n/index';
import { selectLocalized } from '../../utils/bilingual';
import './SearchResultCard.scss';

interface SearchResultCardProps {
    post: ForumPost;
    keyword: string;
    terms?: string[];
}

export function SearchResultCard({ post, keyword, terms }: SearchResultCardProps) {
    const navigate = useNavigate();
    const { currentLang } = useForumI18n();

    const highlightText = (text: string): React.ReactNode => {
        if (!text) return text;
        const effective = Array.from(new Set((terms && terms.length > 0 ? terms : [keyword])
            .map((term) => term.trim())
            .filter(Boolean)));
        if (effective.length === 0) return text;
        const patterns = effective
            .slice()
            .sort((a, b) => b.length - a.length)
            .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const lowerSet = new Set(effective.map((term) => term.toLowerCase()));
        const parts = text.split(new RegExp(`(${patterns.join('|')})`, 'gi'));
        return parts.map((part, i) =>
            lowerSet.has(part.toLowerCase())
                ? <mark key={i} className="search-highlight">{part}</mark>
                : part
        );
    };

    return (
        <div className="search-result-card" onClick={() => navigate(`/post/${post._id}`)}>
            <h3 className="search-result-title">
                {highlightText(selectLocalized(post, currentLang, 'title'))}
            </h3>
            <p className="search-result-preview">
                {highlightText(selectLocalized(post, currentLang, 'contentPreview') || post.contentPreview || '')}
            </p>
            <div className="search-result-meta">
                <Tag color={post.tagName ? undefined : 'default'} style={{ fontSize: 11, lineHeight: '18px' }}>
                    {post.tagName ? translateTagName(post.tagName, currentLang) : t(ForumLanguageKey.Uncategorized)}
                </Tag>
                <span className="search-result-author">{post.authorName}</span>
                <span className="search-result-time">{timeAgo(post.createdAt)}</span>
                <span className="search-result-stat">
                    <MessageOutlined /> {post.commentCount || 0}
                </span>
                <span className="search-result-stat">
                    <LikeOutlined /> {post.likeCount || 0}
                </span>
            </div>
        </div>
    );
}
