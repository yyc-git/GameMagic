import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Drawer, Tabs, List, Button, Empty, Spin, Tag, Typography, Space, Modal } from 'antd';
import { CheckOutlined, CheckCircleOutlined, BellOutlined, ExclamationCircleOutlined, DeleteOutlined } from '@ant-design/icons';
import { useAppSelector, useAppDispatch } from '../../store/hooks';
import { fetchNotifications, markAsRead, markAllAsRead, markAsReadByPost, clearAllNotifications } from '../../store/notificationSlice';
import { useForumI18n, t, ForumLanguageKey } from '../../i18n/useForumI18n';
import { DELETE_NOTIFICATION_TYPES, getNotificationIcon, formatTime, resolveNotificationClick } from '../../utils/notification';
import { getTranslatedUsername } from '../../utils/userDisplay';
import { selectLocalizedCore } from '../../utils/bilingual';
import type { ForumNotification } from '../../types';
import './NotificationDrawer.scss';

const { Text, Paragraph } = Typography;

interface Props {
    open: boolean;
    onClose: () => void;
}

export function NotificationDrawer({ open, onClose }: Props) {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const { isLoggedIn, username } = useAppSelector((state) => state.auth);
    const { notifications, unreadCount, loading, pagination } = useAppSelector((state) => state.notifications);
    const { currentLang } = useForumI18n();
    const [activeTab, setActiveTab] = useState<string>('all');
    const [actionLoading, setActionLoading] = useState(false);

    useEffect(() => {
        if (open && isLoggedIn && username) {
            dispatch(fetchNotifications({
                username,
                page: 1,
                pageSize: 20,
                unreadOnly: activeTab === 'unread',
            }));
        }
    }, [open, isLoggedIn, username, activeTab, dispatch]);

    const handleTabChange = (key: string) => {
        setActiveTab(key);
    };

    const handleMarkRead = (notificationId: string) => {
        dispatch(markAsRead(notificationId));
    };

    const handleMarkAllRead = async () => {
        if (username) {
            setActionLoading(true);
            await dispatch(markAllAsRead(username));
            setActionLoading(false);
        }
    };

    const handleNotificationClick = (item: ForumNotification) => {
        const action = resolveNotificationClick(item);
        // 帖级通知：将该帖文所有未读通知标记为已读（同帖文同步，best-effort）
        if (action.markReadByPost && username && item.postId) {
            dispatch(markAsReadByPost({ username, postId: item.postId }));
        }
        // 无 postId（含删帖告知）：只标记本条已读
        if (action.markReadId) {
            dispatch(markAsRead(action.markReadId));
        }
        // 删帖类型 / 无 postId 一律不跳转
        if (!action.navigate) {
            return;
        }
        onClose();
        // Navigate to post, with optional comment anchor
        const basePath = `/post/${item.postId}`;
        const query = item.commentId ? `?comment=${item.commentId}` : '';
        // 传递 fromNotification 状态，以便 PostDetailPage 在帖子不存在时显示更友好的提示
        const navState = { fromNotification: true };
        if (item.commentId) {
            navigate(basePath + query, { state: navState });
        } else {
            // 无 commentId（如 new_post）时显式滚动到顶部
            window.scrollTo(0, 0);
            navigate(basePath, { state: navState });
        }
    };

    const handleClearAll = () => {
        Modal.confirm({
            title: t(ForumLanguageKey.NotificationClearAll),
            icon: <ExclamationCircleOutlined />,
            content: t(ForumLanguageKey.NotificationClearAllConfirm),
            okText: t(ForumLanguageKey.Confirm),
            cancelText: t(ForumLanguageKey.Cancel),
            onOk: async () => {
                if (username) {
                    setActionLoading(true);
                    await dispatch(clearAllNotifications(username));
                    setActionLoading(false);
                }
            },
        });
    };

    const handleLoadMore = () => {
        if (isLoggedIn && username && pagination && pagination.page * pagination.pageSize < pagination.total) {
            dispatch(fetchNotifications({
                username,
                page: pagination.page + 1,
                pageSize: pagination.pageSize,
                unreadOnly: activeTab === 'unread',
            }));
        }
    };

    /** 判断是否评论类通知，显示评论内容预览而非帖子标题 */
    const isCommentType = (type: ForumNotification['type']) =>
        type === 'comment_post' || type === 'reply_comment' || type === 'new_comment' || type === 'delete_comment' || type === 'post_subscribed_comment';

    /** 判断是否删除类通知，使用灰色普通文字样式 */
    const isDeleteType = (type: ForumNotification['type']) =>
        (DELETE_NOTIFICATION_TYPES as readonly string[]).indexOf(type) !== -1;

    const renderNotificationItem = (item: ForumNotification) => {
        const isUnread = !item.isRead;
        // 按界面语言 + contentLang 选择标题/评论预览的显示版本（与 utils/bilingual.ts selectLocalized 规则一致）
        const displayTitle = selectLocalizedText(item.postTitle, item.postTitleEn, item.contentLang, currentLang);
        const displayCommentPreview = selectLocalizedText(item.commentPreview, item.commentPreviewEn, item.contentLang, currentLang);
        return (
            <List.Item
                className={`notification-item ${isUnread ? 'notification-item-unread' : ''}`}
                onClick={() => handleNotificationClick(item)}
                actions={[
                    isUnread && (
                        <Button
                            key="mark-read"
                            type="text"
                            size="small"
                            icon={<CheckOutlined />}
                            onClick={(e) => {
                                e.stopPropagation();
                                item._id && handleMarkRead(item._id);
                            }}
                        >
                            {t(ForumLanguageKey.NotificationMarkAsRead)}
                        </Button>
                    ),
                ].filter(Boolean)}
            >
                <List.Item.Meta
                    avatar={getNotificationIcon(item.type)}
                    title={<NotificationItemTitle item={item} currentLang={currentLang} />}
                    description={
                        <div>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                {getNotificationTypeText(item.type, item.sourceUsername)}
                            </Text>
                            <br />
                            {isDeleteType(item.type) && displayCommentPreview ? (
                                <Text
                                    ellipsis
                                    className="notification-delete-text"
                                    style={{ maxWidth: 280, fontSize: 13 }}
                                >
                                    {displayCommentPreview}
                                </Text>
                            ) : isDeleteType(item.type) ? (
                                <Text
                                    ellipsis
                                    className="notification-delete-text"
                                    style={{ maxWidth: 280, fontSize: 13 }}
                                >
                                    {displayTitle}
                                </Text>
                            ) : isCommentType(item.type) && displayCommentPreview ? (
                                <Text
                                    ellipsis
                                    className="notification-post-link"
                                    style={{ maxWidth: 280, fontSize: 13 }}
                                >
                                    {displayCommentPreview}
                                </Text>
                            ) : (
                                <Text
                                    ellipsis
                                    className="notification-post-link"
                                    style={{ maxWidth: 280, fontSize: 13 }}
                                >
                                    {displayTitle}
                                </Text>
                            )}
                            <br />
                            <Text type="secondary" style={{ fontSize: 11 }}>
                                {formatTime(item.createdAt)}
                            </Text>
                        </div>
                    }
                />
            </List.Item>
        );
    };

    const tabItems = [
        {
            key: 'all',
            label: (
                <span>
                    {t(ForumLanguageKey.NotificationTabAll)}
                    <span className="notification-tab-count">{pagination?.total > 0 ? ` (${pagination.total})` : ''}</span>
                </span>
            ),
            children: (
                <div className="notification-list-wrapper">
                    {(!notifications || notifications.length === 0) && !loading ? (
                        <Empty description={t(ForumLanguageKey.NotificationEmpty)} />
                    ) : (
                        <>
                            <List
                                dataSource={notifications || []}
                                renderItem={renderNotificationItem}
                                loading={loading}
                                locale={{ emptyText: <Empty description={t(ForumLanguageKey.NotificationEmpty)} /> }}
                            />
                            {pagination && pagination.page * pagination.pageSize < pagination.total && (
                                <div className="notification-load-more">
                                    <Button type="link" onClick={handleLoadMore} loading={loading}>
                                        {t(ForumLanguageKey.LoadMore)}
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            ),
        },
        {
            key: 'unread',
            label: (
                <span>
                    {t(ForumLanguageKey.NotificationTabUnread)}
                    {unreadCount > 0 && (
                        <span className="notification-tab-count"> ({unreadCount})</span>
                    )}
                </span>
            ),
            children: (
                <div className="notification-list-wrapper">
                    {(!notifications || notifications.length === 0) && !loading ? (
                        <Empty description={t(ForumLanguageKey.NotificationNoUnread)} />
                    ) : (
                        <>
                            <List
                                dataSource={notifications || []}
                                renderItem={renderNotificationItem}
                                loading={loading}
                                locale={{ emptyText: <Empty description={t(ForumLanguageKey.NotificationNoUnread)} /> }}
                            />
                            {pagination && pagination.page * pagination.pageSize < pagination.total && (
                                <div className="notification-load-more">
                                    <Button type="link" onClick={handleLoadMore} loading={loading}>
                                        {t(ForumLanguageKey.LoadMore)}
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            ),
        },
    ];

    return (
        <Drawer
            title={
                <Space>
                    <BellOutlined />
                    <span>{t(ForumLanguageKey.NotificationTitle)}</span>
                    {unreadCount > 0 && (
                        <Button
                            type="primary"
                            size="small"
                            icon={<CheckCircleOutlined />}
                            onClick={handleMarkAllRead}
                            loading={actionLoading}
                        >
                            {t(ForumLanguageKey.NotificationMarkAllRead)}
                        </Button>
                    )}
                    {notifications.length > 0 && (
                        <Button
                            type="default"
                            size="small"
                            danger
                            icon={<DeleteOutlined />}
                            onClick={handleClearAll}
                            loading={actionLoading}
                        >
                            {t(ForumLanguageKey.NotificationClearAll)}
                        </Button>
                    )}
                </Space>
            }
            placement="right"
            width={400}
            open={open}
            onClose={onClose}
            className="notification-drawer"
        >
            <Spin spinning={loading}>
                <Tabs
                    activeKey={activeTab}
                    onChange={handleTabChange}
                    items={tabItems}
                    className="notification-tabs"
                />
            </Spin>
        </Drawer>
    );
}

export function getNotificationTypeText(type: ForumNotification['type'], sourceUsername: string): string {
    switch (type) {
        case 'comment_post':
            return t(ForumLanguageKey.NotificationType_comment_post, sourceUsername);
        case 'reply_comment':
            return t(ForumLanguageKey.NotificationType_reply_comment, sourceUsername);
        case 'like_post':
            return t(ForumLanguageKey.NotificationType_like_post, sourceUsername);
        case 'share_post':
            return t(ForumLanguageKey.NotificationType_share_post, sourceUsername);
        case 'new_post':
            return t(ForumLanguageKey.NotificationType_new_post, sourceUsername);
        case 'new_comment':
            return t(ForumLanguageKey.NotificationType_new_comment, sourceUsername);
        case 'edit_post':
            return t(ForumLanguageKey.NotificationType_edit_post, sourceUsername);
        case 'delete_post':
            return t(ForumLanguageKey.NotificationType_delete_post, sourceUsername);
        case 'delete_comment':
            return t(ForumLanguageKey.NotificationType_delete_comment, sourceUsername);
        case 'admin_edit_post':
            return t(ForumLanguageKey.NotificationType_admin_edit_post, sourceUsername);
        case 'admin_delete_post':
            return t(ForumLanguageKey.NotificationType_admin_delete_post, sourceUsername);
        case 'post_subscribed_comment':
            return t(ForumLanguageKey.NotificationType_post_subscribed_comment, sourceUsername);
        case 'post_subscribed_edit':
            return t(ForumLanguageKey.NotificationType_post_subscribed_edit, sourceUsername);
        case 'post_subscribed_delete':
            return t(ForumLanguageKey.NotificationType_post_subscribed_delete, sourceUsername);
        case 'suggestion_status_rejected':
            return t(ForumLanguageKey.NotificationType_suggestion_status_rejected, sourceUsername);
        case 'suggestion_status_adopted':
            return t(ForumLanguageKey.NotificationType_suggestion_status_adopted, sourceUsername);
        case 'suggestion_status_not_adopted':
            return t(ForumLanguageKey.NotificationType_suggestion_status_not_adopted, sourceUsername);
        case 'suggestion_status_in_progress':
            return t(ForumLanguageKey.NotificationType_suggestion_status_in_progress, sourceUsername);
        case 'bug_status_closed':
            return t(ForumLanguageKey.NotificationType_bug_status_closed, sourceUsername);
        case 'bug_status_open':
            return t(ForumLanguageKey.NotificationType_bug_status_open, sourceUsername);
        case 'bug_status_not_exist':
            return t(ForumLanguageKey.NotificationType_bug_status_not_exist, sourceUsername);
        case 'bug_status_cannot_reproduce':
            return t(ForumLanguageKey.NotificationType_bug_status_cannot_reproduce, sourceUsername);
        case 'bug_status_unclear':
            return t(ForumLanguageKey.NotificationType_bug_status_unclear, sourceUsername);
        case 'bug_status_not_a_bug':
            return t(ForumLanguageKey.NotificationType_bug_status_not_a_bug, sourceUsername);
        case 'qa_status_resolved':
            return t(ForumLanguageKey.NotificationType_qa_status_resolved, sourceUsername);
        case 'qa_status_open':
            return t(ForumLanguageKey.NotificationType_qa_status_open, sourceUsername);
        case 'help_status_solved':
            return t(ForumLanguageKey.NotificationType_help_status_solved, sourceUsername);
        case 'help_status_unsolved':
            return t(ForumLanguageKey.NotificationType_help_status_unsolved, sourceUsername);
        case 'discussion_status_open':
            return t(ForumLanguageKey.NotificationType_discussion_status_open, sourceUsername);
        case 'discussion_status_closed':
            return t(ForumLanguageKey.NotificationType_discussion_status_closed, sourceUsername);
        case 'priority_changed':
            return t(ForumLanguageKey.NotificationType_priority_changed, sourceUsername);
        case 'producer_read_post':
            return t(ForumLanguageKey.NotificationType_producer_read_post, sourceUsername);
        default:
            return '';
    }
}

/** 按界面语言 + contentLang 选择通知标题/评论预览的显示版本（委托 utils/bilingual.ts selectLocalizedCore 的 4 条选择规则） */
function selectLocalizedText(
    original: string | undefined,
    translation: string | undefined,
    contentLang: 'zh' | 'en' | undefined,
    currentLang: 'zh' | 'en',
): string {
    if (!original) return translation || '';
    return selectLocalizedCore(original, translation, contentLang, currentLang);
}

/** 通知项标题 — 异步获取翻译后的用户名 */
function NotificationItemTitle({ item, currentLang }: { item: ForumNotification; currentLang: 'zh' | 'en' }) {
    const [translatedName, setTranslatedName] = useState<string>(item.sourceUsername);
    useEffect(() => {
        let cancelled = false;
        getTranslatedUsername(item.sourceUsername, currentLang).then((name) => {
            if (!cancelled) setTranslatedName(name);
        });
        return () => { cancelled = true; };
    }, [item.sourceUsername, currentLang]);
    const isUnread = !item.isRead;
    return (
        <Space size={4}>
            <Text strong>{translatedName}</Text>
            {isUnread && <Tag color="blue" style={{ fontSize: 10, lineHeight: '14px', padding: '0 4px' }}>{t(ForumLanguageKey.NotificationTabUnread)}</Tag>}
        </Space>
    );
}
