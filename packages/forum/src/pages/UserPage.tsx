import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, Spin, Tag } from 'antd';
import { UserOutlined, ArrowLeftOutlined } from '@ant-design/icons';
import { PostCard } from '../components/post/PostCard';
import { PageHelmet } from '../components/seo/PageHelmet';
import * as ForumService from '../api/forumService';
import type { ForumPost } from '../types';
import { useForumI18n, t, ForumLanguageKey } from '../i18n/useForumI18n';
import { useMessage } from '../hooks/useAntdStatic';
import { getTranslatedUsername } from '../utils/userDisplay';
import './UserPage.scss';

export function UserPage() {
    const { currentLang } = useForumI18n();
    const message = useMessage();
    const { userId } = useParams<{ userId: string }>();
    const navigate = useNavigate();

    const [posts, setPosts] = useState<ForumPost[]>([]);
    const [loading, setLoading] = useState(true);
    const [translatedDisplayName, setTranslatedDisplayName] = useState<string | null>(null);

    useEffect(() => {
        if (!userId) return;
        // userId 是 username 或 uid，先尝试按 authorName 查
        (async () => {
            setLoading(true);
            try {
                // 用 authorName 做服务端 where 过滤
                const result = await ForumService.getPostList({ authorName: userId, page: 1, pageSize: 50 });
                const userPosts = result.posts.filter((p) =>
                    [p.authorId, p.authorName].includes(userId)
                );
                setPosts(userPosts);
            } catch (e) {
                console.warn('Failed to load user posts:', e);
                message.error(t(ForumLanguageKey.FailedToLoad));
            } finally {
                setLoading(false);
            }
        })();
    }, [userId]);

    const baseName = posts.length > 0 ? posts[0].authorName : userId;

    // 异步获取翻译后的用户名
    useEffect(() => {
        let cancelled = false;
        getTranslatedUsername(baseName, currentLang).then(name => {
            if (!cancelled) setTranslatedDisplayName(name);
        });
        return () => { cancelled = true; };
    }, [baseName, currentLang]);

    const displayName = translatedDisplayName || baseName;
    const siteNameZh = '游戏魔法 论坛';
    const siteNameEn = 'GameMagic Forum';
    const siteName = currentLang === 'en' ? siteNameEn : siteNameZh;

    return (
        <>
            <PageHelmet
                title={displayName + ' — ' + siteName}
                description={displayName + ' - ' + t(ForumLanguageKey.UserPosts)}
                ogType="profile"
                ogLocale={currentLang === 'en' ? 'en_US' : 'zh_CN'}
            />
        <div className="user-page">
            <Button
                type="text"
                icon={<ArrowLeftOutlined />}
                onClick={() => navigate(-1)}
                className="user-page-back"
            >
                {t(ForumLanguageKey.Back)}
            </Button>

            <div className="user-page-header">
                <div className="user-page-avatar">
                    <UserOutlined />
                </div>
                <div className="user-page-info">
                    <h2 className="user-page-name">{displayName}</h2>
                    <p className="user-page-stats">
                        {t(ForumLanguageKey.Total, String(posts.length))}
                    </p>
                </div>
            </div>

            {loading ? (
                <div className="loading-spinner"><Spin /></div>
            ) : posts.length === 0 ? (
                <div className="empty-state">
                    <div className="empty-icon">📭</div>
                    <p>{t(ForumLanguageKey.NoPosts)}</p>
                </div>
            ) : (
                <div className="user-page-posts">
                    <h3 className="user-page-posts-title">{t(ForumLanguageKey.UserPosts)}</h3>
                    {posts.map((post) => (
                        <PostCard key={post._id} post={post} currentLang={currentLang} />
                    ))}
                </div>
            )}
        </div>
        </>
    );
}
