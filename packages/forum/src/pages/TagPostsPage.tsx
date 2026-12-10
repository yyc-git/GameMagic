import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Pagination, Segmented, Tabs } from 'antd';
import { PostCard } from '../components/post/PostCard';
import { TagBadge } from '../components/tag/TagBadge';
import { PageHelmet } from '../components/seo/PageHelmet';
import * as ForumService from '../api/forumService';
import { useAppSelector } from '../store/hooks';
import { useForumI18n, t, ForumLanguageKey } from '../i18n/useForumI18n';
import { useMessage } from '../hooks/useAntdStatic';
import { translateTagName, translateTagDescription } from '../i18n';
import type { ForumPost, BugStatus, QaStatus, SuggestionStatus, HelpStatus, DiscussionStatus, PostListQuery } from '../types';
import { DISCUSSION_TAG_NAME } from '../utils/discussionStatus';
import './TagPostsPage.scss';

type SortTab = 'latest' | 'hot' | 'likes' | 'essence' | 'priority';

export function TagPostsPage() {
    const { currentLang } = useForumI18n();
    const message = useMessage();
    const { tagName } = useParams<{ tagName: string }>();
    const decodedTagName = tagName ? decodeURIComponent(tagName) : '';
    const tags = useAppSelector((state) => state.forum.tags.toArray());

    const [posts, setPosts] = useState<ForumPost[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<SortTab>('latest');
    const [bugFilter, setBugFilter] = useState<BugStatus | 'all'>('all');
    const [qaFilter, setQaFilter] = useState<QaStatus | 'all'>('all');
    const [suggestionFilter, setSuggestionFilter] = useState<SuggestionStatus | 'all'>('all');
    const [helpFilter, setHelpFilter] = useState<HelpStatus | 'all'>('all');
    const [discussionFilter, setDiscussionFilter] = useState<DiscussionStatus | 'all'>('all');
    const pageSize = 10;

    const siteNameZh = '游戏魔法 论坛';
    const siteNameEn = 'GameMagic Forum';
    const siteName = currentLang === 'en' ? siteNameEn : siteNameZh;
    const currentTag = tags.find((t) => t.name === decodedTagName);
    const isBugTag = decodedTagName === 'bug';
    const isQaTag = decodedTagName === '问答';
    const isSuggestionTag = decodedTagName === '建议';
    const isHelpTag = decodedTagName === '求助';
    const isDiscussionTag = decodedTagName === DISCUSSION_TAG_NAME;

    const TAB_CONFIG: { key: SortTab; label: string }[] = (() => {
        const tabs: { key: SortTab; label: string }[] = [
            { key: 'latest', label: t(ForumLanguageKey.TabLatest) },
            { key: 'hot', label: t(ForumLanguageKey.TabHot) },
            { key: 'likes', label: t(ForumLanguageKey.TabBest) },
            { key: 'essence', label: t(ForumLanguageKey.TabEssence) },
        ];
        // bug/建议 分区额外显示"优先级"Tab
        if (isBugTag || isSuggestionTag) {
            tabs.push({ key: 'priority', label: t(ForumLanguageKey.TabPriority) });
        }
        return tabs;
    })();

    useEffect(() => {
        (async () => {
            setLoading(true);
            try {
                const query: PostListQuery = { tagName: decodedTagName, page, pageSize };

                // Tab 排序
                if (activeTab === 'hot') {
                    query.orderBy = 'viewCount';
                    query.orderDir = 'desc';
                } else if (activeTab === 'likes') {
                    query.orderBy = 'likeCount';
                    query.orderDir = 'desc';
                } else if (activeTab === 'essence') {
                    query.isEssence = true;
                    query.orderBy = 'createdAt';
                    query.orderDir = 'desc';
                } else if (activeTab === 'priority') {
                    query.orderBy = 'sortScore';
                    query.orderDir = 'desc';
                } else {
                    query.orderBy = 'createdAt';
                    query.orderDir = 'desc';
                }

                // Bug 状态过滤
                if (isBugTag && bugFilter !== 'all') {
                    query.bugStatus = bugFilter;
                }

                // 问答状态过滤
                if (isQaTag && qaFilter !== 'all') {
                    query.qaStatus = qaFilter;
                }

                // 建议状态过滤
                if (isSuggestionTag && suggestionFilter !== 'all') {
                    query.suggestionStatus = suggestionFilter;
                }

                // 求助状态过滤
                if (isHelpTag && helpFilter !== 'all') {
                    query.helpStatus = helpFilter;
                }

                // 讨论状态过滤
                if (isDiscussionTag && discussionFilter !== 'all') {
                    query.discussionStatus = discussionFilter;
                }

                const result = await ForumService.getPostList(query);
                setPosts(result.posts);
                setTotal(result.total);
            } catch (_e) {
                console.warn('Failed to load tag posts:', _e);
                message.error(t(ForumLanguageKey.FailedToLoad));
            } finally {
                setLoading(false);
            }
        })();
    }, [decodedTagName, page, activeTab, bugFilter, qaFilter, suggestionFilter, helpFilter, discussionFilter, isBugTag, isQaTag, isSuggestionTag, isHelpTag, isDiscussionTag]);

    const tagTitle = translateTagName(decodedTagName, currentLang);
    const tagDesc = currentTag?.description ? translateTagDescription(currentTag.description, currentLang) : tagTitle;
    const pageTitle = tagTitle + ' — ' + siteName;

    return (
        <>
            <PageHelmet
                title={pageTitle}
                description={tagDesc}
                ogType="website"
                ogLocale={currentLang === 'en' ? 'en_US' : 'zh_CN'}
            />
        <div className="tag-posts-page">
            <div className="tag-posts-header">
                <div className="tag-posts-title-row">
                    <TagBadge tag={currentTag || { name: decodedTagName }} size="default" />
                    <h2 className="tag-posts-title">{translateTagName(decodedTagName, currentLang)}</h2>
                </div>
                {currentTag?.description && (
                    <p className="tag-posts-desc">{translateTagDescription(currentTag.description, currentLang)}</p>
                )}
            </div>

            {/* 排序 Tab */}
            <Tabs
                activeKey={activeTab}
                onChange={(key) => { setActiveTab(key as SortTab); setPage(1); }}
                items={TAB_CONFIG.map(tab => ({ key: tab.key, label: tab.label }))}
            />

            {/* Bug 状态筛选 */}
            {isBugTag && (
                <div className="tag-posts-bug-filter">
                    <Segmented
                        options={[
                            { label: t(ForumLanguageKey.TagBugAll), value: 'all' },
                            { label: t(ForumLanguageKey.TagBugOpen), value: 'open' },
                            { label: t(ForumLanguageKey.TagBugClosed), value: 'closed' },
                            { label: t(ForumLanguageKey.TagBugNotExist), value: 'not-exist' },
                            { label: t(ForumLanguageKey.TagBugCannotReproduce), value: 'cannot-reproduce' },
                            { label: t(ForumLanguageKey.TagBugUnclear), value: 'unclear' },
                            { label: t(ForumLanguageKey.TagBugNotABug), value: 'not-a-bug' },
                        ]}
                        value={bugFilter}
                        onChange={(v) => {
                            setBugFilter(v as BugStatus | 'all');
                            setPage(1);
                        }}
                    />
                </div>
            )}

            {/* 问答状态筛选 */}
            {isQaTag && (
                <div className="tag-posts-qa-filter">
                    <Segmented
                        options={[
                            { label: t(ForumLanguageKey.TagQAAll), value: 'all' },
                            { label: t(ForumLanguageKey.TagQAOpen), value: 'open' },
                            { label: t(ForumLanguageKey.TagQAResolved), value: 'resolved' },
                        ]}
                        value={qaFilter}
                        onChange={(v) => {
                            setQaFilter(v as QaStatus | 'all');
                            setPage(1);
                        }}
                    />
                </div>
            )}

            {/* 建议状态筛选 */}
            {isSuggestionTag && (
                <div className="tag-posts-suggestion-filter">
                    <Segmented
                        options={[
                            { label: t(ForumLanguageKey.TagSuggestionAll), value: 'all' },
                            { label: t(ForumLanguageKey.TagSuggestionAdopted), value: 'adopted' },
                            { label: t(ForumLanguageKey.TagSuggestionNotAdopted), value: 'not-adopted' },
                            { label: t(ForumLanguageKey.TagSuggestionRejected), value: 'rejected' },
                            { label: t(ForumLanguageKey.TagSuggestionInProgress), value: 'in-progress' },
                        ]}
                        value={suggestionFilter}
                        onChange={(v) => {
                            setSuggestionFilter(v as SuggestionStatus | 'all');
                            setPage(1);
                        }}
                    />
                </div>
            )}

            {/* 求助状态筛选 */}
            {isHelpTag && (
                <div className="tag-posts-help-filter">
                    <Segmented
                        options={[
                            { label: t(ForumLanguageKey.TagHelpAll), value: 'all' },
                            { label: t(ForumLanguageKey.TagHelpSolved), value: 'solved' },
                            { label: t(ForumLanguageKey.TagHelpUnsolved), value: 'unsolved' },
                        ]}
                        value={helpFilter}
                        onChange={(v) => {
                            setHelpFilter(v as HelpStatus | 'all');
                            setPage(1);
                        }}
                    />
                </div>
            )}

            {/* 讨论状态筛选 */}
            {isDiscussionTag && (
                <div className="tag-posts-discussion-filter">
                    <Segmented
                        options={[
                            { label: t(ForumLanguageKey.TagDiscussionAll), value: 'all' },
                            { label: t(ForumLanguageKey.TagDiscussionOpen), value: 'open' },
                            { label: t(ForumLanguageKey.TagDiscussionClosed), value: 'closed' },
                        ]}
                        value={discussionFilter}
                        onChange={(v) => {
                            setDiscussionFilter(v as DiscussionStatus | 'all');
                            setPage(1);
                        }}
                    />
                </div>
            )}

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
