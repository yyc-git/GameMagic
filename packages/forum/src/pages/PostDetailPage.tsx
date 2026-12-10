import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { Button, Tag, Popconfirm, Spin, Modal, Input, Select } from 'antd';
import { EditOutlined, DeleteOutlined, EyeOutlined, MessageOutlined, PushpinOutlined, StarOutlined, StarFilled, BugOutlined, QuestionCircleOutlined, CheckCircleOutlined, ClockCircleOutlined, MinusCircleOutlined, LikeOutlined, ArrowLeftOutlined, ShareAltOutlined, BellOutlined, BellFilled } from '@ant-design/icons';
import { XMarkdown } from '@ant-design/x-markdown';
import { useAppSelector, useAppDispatch } from '../store/hooks';
import { markAsReadByPost } from '../store/notificationSlice';
import { useMessage } from '../hooks/useAntdStatic';
import { TagBadge } from '../components/tag/TagBadge';
import { CommentSection } from '../components/comment/CommentSection';
import { PageHelmet } from '../components/seo/PageHelmet';
import { JsonLd } from '../components/seo/JsonLd';
import * as ForumService from '../api/forumService';
import { BASE_PATH } from '../api/config';
import type { ForumPost, ForumComment, QaStatus, SuggestionStatus, HelpStatus, PostPriority, BugStatus, DiscussionStatus } from '../types';
import { useForumI18n, t, ForumLanguageKey } from '../i18n/useForumI18n';
import { isAdmin, getAdminDisplayName } from '../constants';
import { AdminIcon } from '../components/common/AdminIcon';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import { selectLocalized, repairTranslatedMarkdown } from '../utils/bilingual';
import { getTranslatedUsername } from '../utils/userDisplay';
import { getPriorityColor, getPriorityLabel } from '../utils/priority';
import { DISCUSSION_TAG_NAME, resolveDiscussionStatus } from '../utils/discussionStatus';
import { copyText } from '../utils/copyText';
import './PostDetailPage.scss';

// SessionStorage key 前缀用于 viewCount 去重
const VIEW_COUNT_KEY = 'forum_viewed_post_';

// 分享链接构造纯函数：被 handleCopyLink 与 BDD 测试共同使用
// 形态：<origin><BASE_PATH>/#/post/<postId>?language=<lang>
export function buildShareUrl(origin: string, basePath: string, postId: string, lang: string): string {
    return `${origin}${basePath}/#/post/${postId}?language=${lang}`;
}

export function PostDetailPage() {
    const { currentLang } = useForumI18n();
    const message = useMessage();
    const dispatch = useAppDispatch();
    const { postId } = useParams<{ postId: string }>();
    const navigate = useNavigate();
    const locationState = useLocation().state as { fromNotification?: boolean } | null;
    const { isLoggedIn, username } = useAppSelector((state) => state.auth);
    const tags = useAppSelector((state) => state.forum.tags.toArray());

    const [post, setPost] = useState<ForumPost | null>(null);
    const [comments, setComments] = useState<ForumComment[]>([]);
    const [loading, setLoading] = useState(true);
    const [replyTo, setReplyTo] = useState<ForumComment | null>(null);
    const [liked, setLiked] = useState(false);
    const [likeCount, setLikeCount] = useState(0);
    const [subscribed, setSubscribed] = useState(false);
    const [subscribeLoading, setSubscribeLoading] = useState(false);
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [translatedAuthorName, setTranslatedAuthorName] = useState<string | null>(null);
    // commentFormRef 指向 CommentForm 的外层容器 div，用于滚动和聚焦 textarea
    const commentFormRef = useRef<HTMLDivElement>(null);

    const loadPost = useCallback(async () => {
        if (!postId) return;
        setLoading(true);
        try {
            const [p, cResult] = await Promise.all([
                ForumService.getPostById(postId),
                ForumService.getCommentsByPost({ postId }),
            ]);
            setPost(p);
            setComments(cResult.comments);

            // 检查当前用户是否已点赞和订阅
            if (p && username) {
                const [hasLikedResult, isSubscribedResult] = await Promise.all([
                    ForumService.hasLiked(postId, username),
                    ForumService.isSubscribed(postId, username),
                ]);
                setLiked(hasLikedResult);
                setLikeCount(p.likeCount || 0);
                setSubscribed(isSubscribedResult);
            }

            // 管理员阅读玩家发布的 bug/建议帖后标记已读
            if (p && username && isAdmin(username) && !isAdmin(p.authorName) && (p.tagName === 'bug' || p.tagName === '建议') && p.readByAdmin !== true) {
                ForumService.markAsReadByAdmin(postId, username).then(() => {
                    setPost((prev) => (prev ? { ...prev, readByAdmin: true } : prev));
                }).catch((err) => {
                    console.error('[readByAdmin] mark failed:', err);
                });
            }

            // 增加阅读数（每个 session 仅递增一次）
            if (p) {
                const flagKey = VIEW_COUNT_KEY + postId;
                if (!sessionStorage.getItem(flagKey)) {
                    // best-effort: viewCount 不准确可接受，无需用户感知
                    ForumService.incrementPostViewCount(postId).catch((err) => {
                        console.error('[viewCount] increment failed:', err);
                    });
                    sessionStorage.setItem(flagKey, '1');
                }
            }
        } catch (_e) {
        } finally {
            setLoading(false);
        }
    }, [postId, username]);

    useEffect(() => {
        loadPost();
    }, [loadPost]);

    // 进入帖子详情页时滚动到顶部，而不是评论区域
    useEffect(() => {
        window.scrollTo(0, 0);
    }, []);

    // 打开帖文 → 同帖文所有未读通知标记为已读（best-effort，失败不影响页面）
    // 用 ref 记录已触发过的 postId，post 引用变化（re-fetch）时不再重复调用，避免重复 DB 查询 + batch 提交
    const markAsReadByPostTriggeredRef = useRef<string | null>(null);
    useEffect(() => {
        if (post && username && postId) {
            if (markAsReadByPostTriggeredRef.current === postId) return;
            markAsReadByPostTriggeredRef.current = postId;
            dispatch(markAsReadByPost({ username, postId }));
        }
    }, [post, username, postId, dispatch]);

    // 异步获取翻译后的作者名
    useEffect(() => {
        let cancelled = false;
        if (post) {
            getTranslatedUsername(post.authorName, currentLang).then(name => {
                if (!cancelled) setTranslatedAuthorName(name);
            });
        }
        return () => { cancelled = true; };
    }, [post?.authorName, currentLang]);

    // 检测 comment 查询参数，滚动到对应评论位置
    // 使用 requestAnimationFrame 轮询确保 DOM 渲染完成
    const [searchParams] = useSearchParams();
    useEffect(() => {
        const commentId = searchParams.get('comment');
        if (!commentId) return;

        let attempts = 0;
        const maxAttempts = 50; // ~5s with 100ms intervals

        const tryScroll = () => {
            const el = document.getElementById(`comment-${commentId}`);
            if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                // Brief highlight effect
                el.classList.add('comment-highlight');
                setTimeout(() => el.classList.remove('comment-highlight'), 2000);
            } else if (attempts < maxAttempts) {
                attempts++;
                setTimeout(tryScroll, 100);
            }
        };

        tryScroll();
    }, [searchParams, post, comments]);

    // 内容渲染后为所有 <a> 添加 target="_blank"
    const contentRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!contentRef.current) return;
        const links = contentRef.current.querySelectorAll('a');
        links.forEach((link) => {
            if (!link.getAttribute('target')) {
                link.setAttribute('target', '_blank');
                link.setAttribute('rel', 'noopener noreferrer');
            }
        });
    }, [post?.content, post?.contentType]);

    const handleCommentSubmit = async (
        content: string,
        parentId?: string | null,
        replyToUserId?: string | null,
        replyToUserName?: string | null,
        contentEn?: string,
        contentLang?: 'zh' | 'en',
    ) => {
        if (!postId) return;
        try {
            const result = await ForumService.createComment({
                postId,
                content,
                parentId: parentId || null,
                replyToUserId: replyToUserId || null,
                replyToUserName: replyToUserName || null,
                contentEn,
                contentLang,
            }, username || '');
            message.success(t(ForumLanguageKey.SuccessCreated));
            await loadPost();
            setReplyTo(null);
            setTimeout(() => {
                document.getElementById('comment-' + result._id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 100);
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToCreate));
        }
    };

    const handleReply = (comment: ForumComment) => {
        setReplyTo(comment);
        // Wait for state update and DOM render, then scroll and focus
        setTimeout(() => {
            commentFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const textarea = commentFormRef.current?.querySelector('textarea');
            if (textarea) {
                textarea.focus();
            }
        }, 100);
    };

    const handleDeleteComment = async (commentId: string) => {
        if (!postId) return;
        try {
            await ForumService.deleteComment(commentId, postId, username);
            message.success(t(ForumLanguageKey.SuccessDeleted));
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToDelete));
        }
    };

    const handleDeletePost = async () => {
        if (!postId) return;
        try {
            await ForumService.deletePost(postId, username);
            message.success(t(ForumLanguageKey.SuccessDeleted));
            navigate('/');
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToDelete));
        }
    };

    const handleTogglePinned = async () => {
        if (!postId || !post) return;
        try {
            await ForumService.setPostPinned(postId, !post.isPinned);
            message.success(post.isPinned ? t(ForumLanguageKey.Cancel) + t(ForumLanguageKey.PostPinned) : t(ForumLanguageKey.PostPinned));
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToLoad));
        }
    };

    const handleToggleEssence = async () => {
        if (!postId || !post) return;
        try {
            await ForumService.setPostEssence(postId, !post.isEssence);
            message.success(post.isEssence ? t(ForumLanguageKey.Cancel) + t(ForumLanguageKey.PostEssence) : t(ForumLanguageKey.PostEssence));
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToLoad));
        }
    };

    const handleSetBugStatus = async (status: BugStatus) => {
        if (!postId) return;
        try {
            await ForumService.setBugStatus(postId, status, username!);
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToUpdate));
        }
    };

    const handleToggleQaStatus = async () => {
        if (!postId || !post) return;
        const newStatus: QaStatus = post.qaStatus === 'resolved' ? 'open' : 'resolved';
        try {
            await ForumService.setQaStatus(postId, newStatus, username);
            message.success(newStatus === 'resolved' ? t(ForumLanguageKey.QAResolved) : t(ForumLanguageKey.QAOpen));
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToLoad));
        }
    };

    const handleSetSuggestionStatus = async (status: SuggestionStatus) => {
        if (!postId) return;
        try {
            await ForumService.setSuggestionStatus(postId, status, username!);
            message.success(status === 'adopted' ? t(ForumLanguageKey.SuggestionAdopted) : status === 'rejected' ? t(ForumLanguageKey.SuggestionRejected) : status === 'in-progress' ? t(ForumLanguageKey.SuggestionInProgress) : t(ForumLanguageKey.SuggestionNotAdopted));
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToUpdate));
        }
    };

    const handleToggleHelpStatus = async () => {
        if (!postId || !post) return;
        const newStatus: HelpStatus = post.helpStatus === 'solved' ? 'unsolved' : 'solved';
        try {
            await ForumService.setHelpStatus(postId, newStatus, username);
            message.success(newStatus === 'solved' ? t(ForumLanguageKey.HelpSolved) : t(ForumLanguageKey.HelpUnsolved));
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToLoad));
        }
    };

    const handleToggleDiscussionStatus = async () => {
        if (!postId || !post) return;
        const newStatus: DiscussionStatus = resolveDiscussionStatus(post) === 'closed' ? 'open' : 'closed';
        try {
            await ForumService.setDiscussionStatus(postId, newStatus, username);
            message.success(newStatus === 'closed' ? t(ForumLanguageKey.DiscussionClosed) : t(ForumLanguageKey.DiscussionOpen));
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToLoad));
        }
    };

    const handleSetPriority = async (priority: PostPriority) => {
        if (!postId) return;
        try {
            await ForumService.setPostPriority(postId, priority, username!);
            message.success(t(ForumLanguageKey.PriorityLabel) + ': ' + getPriorityLabel(priority));
            loadPost();
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToUpdate));
        }
    };

    const handleToggleLike = async () => {
        if (!postId || !username) {
            message.warning(t(ForumLanguageKey.LoginRequired));
            return;
        }
        try {
            const result = await ForumService.likePost(postId, username);
            setLiked(result.liked);
            setLikeCount(result.likeCount);
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToLoad));
        }
    };

    const handleSubscribe = async () => {
        if (!postId || !username) {
            message.warning(t(ForumLanguageKey.LoginRequired));
            return;
        }
        setSubscribeLoading(true);
        try {
            await ForumService.subscribeToPost(postId, username);
            setSubscribed(true);
            message.success(t(ForumLanguageKey.SuccessSubscribed));
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToUpdate));
        } finally {
            setSubscribeLoading(false);
        }
    };

    const handleUnsubscribe = async () => {
        if (!postId || !username) {
            message.warning(t(ForumLanguageKey.LoginRequired));
            return;
        }
        setSubscribeLoading(true);
        try {
            await ForumService.unsubscribeFromPost(postId, username);
            setSubscribed(false);
            message.success(t(ForumLanguageKey.SuccessUnsubscribed));
        } catch (_e) {
            message.error(t(ForumLanguageKey.FailedToUpdate));
        } finally {
            setSubscribeLoading(false);
        }
    };

    const shareUrl = postId ? buildShareUrl(window.location.origin, BASE_PATH, postId, currentLang) : '';

    const copyShareLink = async (closeOnSuccess: boolean) => {
        const copied = await copyText(shareUrl);
        if (copied) {
            message.success(t(ForumLanguageKey.LinkCopied));
            if (closeOnSuccess) {
                setShareModalOpen(false);
            }
        } else {
            message.error(t(ForumLanguageKey.ShareCopyFailed));
        }
    };

    const handleCopyLink = () => copyShareLink(true);

    const handleOpenShare = () => {
        setShareModalOpen(true);
        // 🔔 share_post: 分享帖子时通知帖子作者
        if (post && isLoggedIn && username && post.authorName !== username) {
            ForumService.createNotification('share_post', post.authorName, username, post._id!, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang);
        }
        // 点一次分享即自动复制（弹窗与通知时机均保留）
        void copyShareLink(false);
    };

    const currentTag = post ? tags.find((t) => t._id === post.tagId) : undefined;
    const isAuthor = isLoggedIn && username === post?.authorName;
    const isModerator = isLoggedIn && username ? isAdmin(username) : false;
    const isBugPost = post?.tagName === 'bug';
    const isQaPost = post?.tagName === '问答';
    const isSuggestionPost = post?.tagName === '建议';
    const isHelpPost = post?.tagName === '求助';
    const isDiscussionPost = post?.tagName === DISCUSSION_TAG_NAME;
    const ds = post ? resolveDiscussionStatus(post) : 'open';
    const timeStr = (ts: number) => new Date(ts).toLocaleString();

    const siteNameZh = '游戏魔法 论坛';
    const siteNameEn = 'GameMagic Forum';
    const siteName = currentLang === 'en' ? siteNameEn : siteNameZh;
    const postTitle = post ? selectLocalized(post, currentLang, 'title') : '';
    const contentPreview = post ? selectLocalized(post, currentLang, 'contentPreview') || (selectLocalized(post, currentLang, 'content') || '').substring(0, 160) : '';
    const pageTitle = post ? postTitle + ' — ' + siteName : siteName;
    const ogLocale = currentLang === 'en' ? 'en_US' : 'zh_CN';

    if (loading) {
        return <div className="loading-spinner"><Spin /></div>;
    }

    if (!post) {
        return (
            <div className="empty-state">
                <div className="empty-icon">🔍</div>
                <p>{locationState?.fromNotification ? t(ForumLanguageKey.PostDeletedOrNotAvailable) : t(ForumLanguageKey.LoadingFailed)}</p>
                <Button onClick={() => navigate('/')}>{t(ForumLanguageKey.Back)}</Button>
            </div>
        );
    }

    return (
        <>
            <PageHelmet
                title={pageTitle}
                description={contentPreview}
                ogType="article"
                ogLocale={ogLocale}
                ogArticlePublishedTime={post.createdAt ? new Date(post.createdAt).toISOString() : undefined}
                ogArticleAuthor={post.authorName}
                twitterCard
            />
            <JsonLd data={{
                '@context': 'https://schema.org',
                '@type': 'DiscussionForumPosting',
                headline: postTitle,
                author: { '@type': 'Person', name: post.authorName },
                datePublished: post.createdAt ? new Date(post.createdAt).toISOString() : undefined,
                dateModified: post.updatedAt ? new Date(post.updatedAt).toISOString() : new Date(post.createdAt).toISOString(),
                interactionStatistic: [
                    { '@type': 'InteractionCounter', interactionType: 'https://schema.org/LikeAction', userInteractionCount: post.likeCount || 0 },
                    { '@type': 'InteractionCounter', interactionType: 'https://schema.org/CommentAction', userInteractionCount: post.commentCount || 0 },
                ],
                description: contentPreview,
            }} />
        <div className="post-detail-page">
            <Button
                type="text"
                icon={<ArrowLeftOutlined />}
                onClick={() => navigate(-1)}
                className="post-detail-back"
            >
                {t(ForumLanguageKey.Back)}
            </Button>

            <article className="post-detail">
                <div className="post-detail-header">
                    <div className="post-detail-badges">
                        <TagBadge tag={currentTag || { name: post.tagName }} />
                        {post.isPinned && <Tag icon={<PushpinOutlined />} color="warning">{t(ForumLanguageKey.PostPinned)}</Tag>}
                        {post.isEssence && <Tag icon={<StarOutlined />} color="purple">{t(ForumLanguageKey.PostEssence)}</Tag>}
                        {post.bugStatus === 'open' && <Tag icon={<BugOutlined />} color="error">{t(ForumLanguageKey.BugReport)}</Tag>}
                        {post.bugStatus === 'closed' && <Tag icon={<BugOutlined />} color="success">{t(ForumLanguageKey.BugFixed)}</Tag>}
                        {post.bugStatus === 'not-exist' && <Tag icon={<BugOutlined />} color="default">{t(ForumLanguageKey.BugNotExist)}</Tag>}
                        {post.bugStatus === 'cannot-reproduce' && <Tag icon={<BugOutlined />} color="warning">{t(ForumLanguageKey.BugCannotReproduce)}</Tag>}
                        {post.bugStatus === 'unclear' && <Tag icon={<BugOutlined />} color="processing">{t(ForumLanguageKey.BugUnclear)}</Tag>}
                        {post.bugStatus === 'not-a-bug' && <Tag icon={<BugOutlined />} color="default">{t(ForumLanguageKey.BugNotABug)}</Tag>}
                        {isQaPost && post.qaStatus === 'open' && <Tag icon={<QuestionCircleOutlined />} color="warning">{t(ForumLanguageKey.QAOpen)}</Tag>}
                        {isQaPost && post.qaStatus === 'resolved' && <Tag icon={<CheckCircleOutlined />} color="success">{t(ForumLanguageKey.QAResolved)}</Tag>}
                        {isSuggestionPost && post.suggestionStatus === 'adopted' && <Tag icon={<CheckCircleOutlined />} color="success">{t(ForumLanguageKey.SuggestionAdopted)}</Tag>}
                        {isSuggestionPost && post.suggestionStatus === 'not-adopted' && <Tag icon={<ClockCircleOutlined />} color="processing">{t(ForumLanguageKey.SuggestionNotAdopted)}</Tag>}
                        {isSuggestionPost && post.suggestionStatus === 'rejected' && <Tag icon={<MinusCircleOutlined />} color="error">{t(ForumLanguageKey.SuggestionRejected)}</Tag>}
                        {isHelpPost && post.helpStatus === 'solved' && <Tag icon={<CheckCircleOutlined />} color="success">{t(ForumLanguageKey.HelpSolved)}</Tag>}
                        {isHelpPost && post.helpStatus === 'unsolved' && <Tag icon={<QuestionCircleOutlined />} color="warning">{t(ForumLanguageKey.HelpUnsolved)}</Tag>}
                        {isDiscussionPost && ds === 'open' && <Tag icon={<ClockCircleOutlined />} color="success">{t(ForumLanguageKey.DiscussionOpen)}</Tag>}
                        {isDiscussionPost && ds === 'closed' && <Tag icon={<CheckCircleOutlined />} color="default">{t(ForumLanguageKey.DiscussionClosed)}</Tag>}
                        {/* 优先级标签：仅建议/Bug 分区显示 */}
                        {(isSuggestionPost || isBugPost) && post.priority && (
                            <Tag
                                color={getPriorityColor(post.priority)}
                                className="post-priority-tag"
                            >
                                {getPriorityLabel(post.priority)}
                            </Tag>
                        )}
                        {/* 制作人阅读状态：仅 bug/建议分区且非管理员作者 */}
                        {(isBugPost || isSuggestionPost) && !isAdmin(post.authorName) && (
                            <Tag color={post.readByAdmin ? 'success' : 'default'}>
                                {post.readByAdmin ? t(ForumLanguageKey.PostReadByDevTeam) : t(ForumLanguageKey.PostNotReadByDevTeam)}
                            </Tag>
                        )}
                    </div>
                    <h1 className="post-detail-title">{selectLocalized(post, currentLang, 'title')}</h1>
                    <div className="post-detail-meta">
                        <span className="post-detail-author">{isAdmin(post.authorName) ? <><AdminIcon username={post.authorName} /> {getAdminDisplayName(post.authorName, currentLang)}</> : (translatedAuthorName || post.authorName)}</span>
                        <span className="post-detail-meta-sep">·</span>
                        <span>{t(ForumLanguageKey.PostedAt)} {timeStr(post.createdAt)}</span>
                        {post.updatedAt > post.createdAt && (
                            <>
                                <span className="post-detail-meta-sep">·</span>
                                <span>{t(ForumLanguageKey.EditedAt)} {timeStr(post.updatedAt)}</span>
                            </>
                        )}
                        {post.lastEditedBy && (
                            <>
                                <span className="post-detail-meta-sep">·</span>
                                <span>{t(ForumLanguageKey.LastEditedByText, isAdmin(post.lastEditedBy) ? getAdminDisplayName(post.lastEditedBy, currentLang) : post.lastEditedBy)}</span>
                            </>
                        )}
                        <span className="post-detail-meta-sep">·</span>
                        <span><EyeOutlined /> {post.viewCount || 0}</span>
                        <span className="post-detail-meta-sep">·</span>
                        <span><MessageOutlined /> {post.commentCount || 0}</span>
                    </div>
                </div>

                <section className="post-detail-content markdown-content" ref={contentRef}>
                    {post.contentType === 'html' ? (
                        <div
                            className="post-detail-html-content"
                            dangerouslySetInnerHTML={{ __html: sanitizeHtml(selectLocalized(post, currentLang, 'content')) }}
                        />
                    ) : (
                        <XMarkdown>{repairTranslatedMarkdown(selectLocalized(post, currentLang, 'content'))}</XMarkdown>
                    )}
                </section>

                {/* 点赞与分享区域 */}
                <div className="post-detail-like-section">
                    <Button
                        className="post-detail-like-btn"
                        type={liked ? 'primary' : 'default'}
                        icon={liked ? <StarFilled /> : <StarOutlined />}
                        onClick={handleToggleLike}
                    >
                        {t(ForumLanguageKey.Likes)} {likeCount > 0 && `(${likeCount})`}
                    </Button>
                    <Button
                        className="post-detail-share-btn"
                        type="default"
                        icon={<ShareAltOutlined />}
                        onClick={handleOpenShare}
                    >
                        {t(ForumLanguageKey.Share)}
                    </Button>
                    {/* 订阅按钮：已登录才显示 */}
                    {isLoggedIn && username && (
                        subscribed ? (
                            <Button
                                className="post-detail-subscribe-btn"
                                type="default"
                                icon={<BellFilled />}
                                loading={subscribeLoading}
                                onClick={handleUnsubscribe}
                            >
                                {t(ForumLanguageKey.Subscribed)}
                            </Button>
                        ) : (
                            <Popconfirm
                                title={t(ForumLanguageKey.SubscribeConfirm)}
                                onConfirm={handleSubscribe}
                                okText={t(ForumLanguageKey.Confirm)}
                                cancelText={t(ForumLanguageKey.Cancel)}
                            >
                                <Button
                                    className="post-detail-subscribe-btn"
                                    type="primary"
                                    icon={<BellOutlined />}
                                    loading={subscribeLoading}
                                >
                                    {t(ForumLanguageKey.Subscribe)}
                                </Button>
                            </Popconfirm>
                        )
                    )}
                </div>

                <Modal
                    title={t(ForumLanguageKey.Share)}
                    open={shareModalOpen}
                    onCancel={() => setShareModalOpen(false)}
                    footer={[
                        <Button key="cancel" onClick={() => setShareModalOpen(false)}>
                            {t(ForumLanguageKey.Cancel)}
                        </Button>,
                        <Button key="copy" type="primary" icon={<ShareAltOutlined />} onClick={handleCopyLink}>
                            {t(ForumLanguageKey.CopyLink)}
                        </Button>,
                    ]}
                >
                    <Input value={shareUrl} readOnly />
                </Modal>

                {/* 版主操作：置顶 / 精华 / 设置优先级 */}
                {isModerator && (
                    <div className="post-detail-moderator-actions">
                        <Button
                            icon={<PushpinOutlined />}
                            onClick={handleTogglePinned}
                        >
                            {post.isPinned ? t(ForumLanguageKey.Cancel) + t(ForumLanguageKey.PostPinned) : t(ForumLanguageKey.PostPinned)}
                        </Button>
                        <Button
                            icon={<StarOutlined />}
                            onClick={handleToggleEssence}
                        >
                            {post.isEssence ? t(ForumLanguageKey.Cancel) + t(ForumLanguageKey.PostEssence) : t(ForumLanguageKey.PostEssence)}
                        </Button>
                        {/* 管理员可设置优先级（仅建议/Bug 分区） */}
                        {(isSuggestionPost || isBugPost) && (
                            <Select
                                value={post.priority || 'low'}
                                onChange={handleSetPriority}
                                className="post-detail-priority-select"
                                style={{ minWidth: 90 }}
                                options={[
                                    { value: 'low', label: t(ForumLanguageKey.PriorityLow) },
                                    { value: 'medium', label: t(ForumLanguageKey.PriorityMedium) },
                                    { value: 'high', label: t(ForumLanguageKey.PriorityHigh) },
                                ]}
                            />
                        )}
                    </div>
                )}

                {/* 作者/版主操作 */}
                {(isAuthor || isModerator) && (
                    <div className="post-detail-actions">
                        {(isAuthor || isModerator) && (
                            <Button icon={<EditOutlined />} onClick={() => navigate(`/post/${postId}/edit`)}>
                                {t(ForumLanguageKey.EditPost)}
                            </Button>
                        )}
                        {(isAuthor || isModerator) && isBugPost && (
                            <Select
                                value={post.bugStatus || undefined}
                                onChange={(v) => handleSetBugStatus(v as BugStatus)}
                                className="post-detail-bug-select"
                                style={{ minWidth: 130 }}
                                placeholder={t(ForumLanguageKey.BugStatusTitle)}
                                options={[
                                    { value: 'open', label: t(ForumLanguageKey.BugReport) },
                                    { value: 'closed', label: t(ForumLanguageKey.BugFixed) },
                                    { value: 'not-exist', label: t(ForumLanguageKey.BugNotExist) },
                                    { value: 'cannot-reproduce', label: t(ForumLanguageKey.BugCannotReproduce) },
                                    { value: 'unclear', label: t(ForumLanguageKey.BugUnclear) },
                                    { value: 'not-a-bug', label: t(ForumLanguageKey.BugNotABug) },
                                ]}
                            />
                        )}
                        {(isAuthor || isModerator) && isQaPost && (
                            <Button
                                icon={post.qaStatus === 'resolved' ? <QuestionCircleOutlined /> : <CheckCircleOutlined />}
                                onClick={handleToggleQaStatus}
                            >
                                {post.qaStatus === 'resolved' ? t(ForumLanguageKey.QAOpen) : t(ForumLanguageKey.QAResolved)}
                            </Button>
                        )}
                        {isModerator && isSuggestionPost && (
                            <Select
                                value={post.suggestionStatus || undefined}
                                onChange={handleSetSuggestionStatus}
                                className="post-detail-suggestion-select"
                                style={{ minWidth: 120 }}
                                placeholder={t(ForumLanguageKey.SuggestionStatusTitle)}
                                options={[
                                    { value: 'adopted', label: t(ForumLanguageKey.SuggestionAdoptedLabel) },
                                    { value: 'not-adopted', label: t(ForumLanguageKey.SuggestionNotAdoptedLabel) },
                                    { value: 'rejected', label: t(ForumLanguageKey.SuggestionRejectedLabel) },
                                    { value: 'in-progress', label: t(ForumLanguageKey.SuggestionInProgressLabel) },
                                ]}
                            />
                        )}
                        {(isAuthor || isModerator) && isHelpPost && (
                            <Button
                                icon={post.helpStatus === 'solved' ? <QuestionCircleOutlined /> : <CheckCircleOutlined />}
                                onClick={handleToggleHelpStatus}
                            >
                                {post.helpStatus === 'solved' ? t(ForumLanguageKey.HelpUnsolvedLabel) : t(ForumLanguageKey.HelpSolvedLabel)}
                            </Button>
                        )}
                        {(isAuthor || isModerator) && isDiscussionPost && (
                            <Button
                                icon={ds === 'closed' ? <ClockCircleOutlined /> : <CheckCircleOutlined />}
                                onClick={handleToggleDiscussionStatus}
                            >
                                {ds === 'closed' ? t(ForumLanguageKey.DiscussionOpen) : t(ForumLanguageKey.DiscussionClosed)}
                            </Button>
                        )}
                        {(isAuthor || isModerator) && (
                            <Popconfirm title={t(ForumLanguageKey.ConfirmDeletePost)} onConfirm={handleDeletePost} okText={t(ForumLanguageKey.Delete)} cancelText={t(ForumLanguageKey.Cancel)}>
                                <Button danger icon={<DeleteOutlined />}>
                                    {t(ForumLanguageKey.DeletePost)}
                                </Button>
                            </Popconfirm>
                        )}
                    </div>
                )}
            </article>

            <CommentSection
                postId={postId!}
                comments={comments}
                isLoggedIn={isLoggedIn}
                replyTo={replyTo}
                formRef={commentFormRef}
                onReply={handleReply}
                onCancelReply={() => setReplyTo(null)}
                onSubmit={handleCommentSubmit}
                onDelete={handleDeleteComment}
            />
        </div>
        </>
    );
}
