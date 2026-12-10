import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pagination } from 'antd';
import { PostCard } from '../components/post/PostCard';
import { PageHelmet } from '../components/seo/PageHelmet';
import { JsonLd } from '../components/seo/JsonLd';
import * as ForumService from '../api/forumService';
import type { ForumPost, PostListQuery } from '../types';
import { useForumI18n, t, ForumLanguageKey } from '../i18n/useForumI18n';
import { useMessage } from '../hooks/useAntdStatic';
import { AUTO_PATROL_AUTHOR_ID } from '../constants';
import './HomePage.scss';

const excludeAuthorIds = [AUTO_PATROL_AUTHOR_ID];

type SortTab = 'latest' | 'hot' | 'likes' | 'essence';

const SORT_CONFIG: Record<SortTab, {
    pinnedOrderBy: string;
    pinnedOrderDir?: 'asc' | 'desc';
    normalQuery: Omit<PostListQuery, 'page' | 'pageSize'>;
}> = {
    latest: {
        pinnedOrderBy: 'createdAt',
        pinnedOrderDir: 'desc',
        normalQuery: { orderBy: 'createdAt', isPinned: false, excludeAuthorIds },
    },
    hot: {
        pinnedOrderBy: 'viewCount',
        pinnedOrderDir: 'desc',
        normalQuery: { orderBy: 'viewCount', orderDir: 'desc', isPinned: false, excludeAuthorIds },
    },
    likes: {
        pinnedOrderBy: 'likeCount',
        pinnedOrderDir: 'desc',
        normalQuery: { orderBy: 'likeCount', orderDir: 'desc', isPinned: false, excludeAuthorIds },
    },
    essence: {
        pinnedOrderBy: 'createdAt',
        pinnedOrderDir: 'asc',
        normalQuery: { orderBy: 'createdAt', orderDir: 'desc', isEssence: true, isPinned: false, excludeAuthorIds },
    },
};

export function HomePage() {
    const { currentLang } = useForumI18n();
    const message = useMessage();

    const TAB_CONFIG: { key: SortTab; label: string; description: string }[] = [
        { key: 'latest', label: t(ForumLanguageKey.TabLatest), description: t(ForumLanguageKey.TabLatest) },
        { key: 'hot', label: t(ForumLanguageKey.TabHot), description: t(ForumLanguageKey.TabHot) },
        { key: 'likes', label: t(ForumLanguageKey.TabBest), description: t(ForumLanguageKey.TabBest) },
        { key: 'essence', label: t(ForumLanguageKey.TabEssence), description: t(ForumLanguageKey.TabEssence) },
    ];

    function getSortTitle(tab: SortTab): string {
        const config = TAB_CONFIG.find(t => t.key === tab);
        return config ? config.description : t(ForumLanguageKey.TabLatest);
    }

    const [searchParams, setSearchParams] = useSearchParams();
    const tabParam = searchParams.get('tab') as SortTab | null;
    const activeTab: SortTab = tabParam && TAB_CONFIG.some(t => t.key === tabParam) ? tabParam : 'latest';

    const [posts, setPosts] = useState<ForumPost[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const pageSize = 10;

    useEffect(() => {
        (async () => {
            setLoading(true);
            try {
                const config = SORT_CONFIG[activeTab];
                const [pinnedResult, normalResult] = await Promise.all([
                    ForumService.getPostList({
                        isPinned: true,
                        orderBy: config.pinnedOrderBy,
                        orderDir: config.pinnedOrderDir ?? 'desc',
                        pageSize: 50,
                        excludeAuthorIds,
                    }),
                    ForumService.getPostList({ page, pageSize, ...config.normalQuery }),
                ]);
                // Pinned posts at top, dedup them from normal results
                const dedupedNormal = normalResult.posts.filter(
                    r => !pinnedResult.posts.find(p => p._id === r._id),
                );
                const mergedPosts = [...pinnedResult.posts, ...dedupedNormal];
                setPosts(mergedPosts);
                setTotal(normalResult.total);
            } catch (_e) {
                console.warn('Failed to load posts:', _e);
                message.error(t(ForumLanguageKey.FailedToLoad));
            } finally {
                setLoading(false);
            }
        })();
    }, [page, activeTab]);

    const handleTabChange = (tab: SortTab) => {
        setPage(1);
        setSearchParams(tab === 'latest' ? {} : { tab });
    };

    const titleZh = '游戏魔法 论坛 — 玩家社区';
    const titleEn = 'GameMagic Forum — Community';
    const title = currentLang === 'en' ? titleEn : titleZh;
    const descZh = '游戏魔法 玩家社区，讨论游戏攻略、分享作品、反馈问题。';
    const descEn = 'GameMagic player community: discuss guides, share creations, report issues.';
    const description = currentLang === 'en' ? descEn : descZh;
    const siteNameZh = '游戏魔法 论坛';
    const siteNameEn = 'GameMagic Forum';

    return (
        <>
            <PageHelmet
                title={title}
                description={description}
                ogType="website"
                ogLocale={currentLang === 'en' ? 'en_US' : 'zh_CN'}
            />
            <JsonLd data={{
                '@context': 'https://schema.org',
                '@type': 'WebSite',
                name: currentLang === 'en' ? siteNameEn : siteNameZh,
                description: description,
            }} />
        <div className="home-page">
            <div className="home-page-header">
                <h2 className="home-page-title">{getSortTitle(activeTab)}</h2>
                <div className="home-page-tabs">
                    {TAB_CONFIG.map(tab => (
                        <span
                            key={tab.key}
                            className={`home-page-tab ${activeTab === tab.key ? 'active' : ''}`}
                            onClick={() => handleTabChange(tab.key)}
                        >
                            {tab.label}
                        </span>
                    ))}
                </div>
            </div>

            {loading ? (
                <div className="loading-spinner">{t(ForumLanguageKey.Loading)}</div>
            ) : posts.length === 0 ? (
                <div className="empty-state">
                    <div className="empty-icon">📭</div>
                    <p>{t(ForumLanguageKey.NoPosts)}</p>
                </div>
            ) : (
                <>
                    <div className="post-list">
                        {posts.map((post) => (
                            <PostCard key={post._id} post={post} currentLang={currentLang} />
                        ))}
                    </div>
                    {total > pageSize && (
                        <div className="pagination-wrapper">
                            <Pagination
                                current={page}
                                total={total}
                                pageSize={pageSize}
                                onChange={setPage}
                                showSizeChanger={false}
                                showTotal={(total) => t(ForumLanguageKey.Total, String(total))}
                            />
                        </div>
                    )}
                </>
            )}
        </div>
        </>
    );
}
