/**
 * 通知工具函数
 *
 * 从 NotificationDrawer 中提取，降低组件复杂度
 */
import React from 'react';
import {
    CommentOutlined, MessageOutlined, LikeOutlined,
    ShareAltOutlined, FileAddOutlined, BellOutlined,
    DeleteOutlined, EditOutlined, MinusCircleOutlined, SettingOutlined, CheckCircleOutlined, QuestionCircleOutlined, CloseCircleOutlined, ClockCircleOutlined, EyeOutlined,
} from '@ant-design/icons';
import { t, ForumLanguageKey } from '../i18n/useForumI18n';
import type { ForumNotification } from '../types';

export function getNotificationIcon(type: ForumNotification['type']) {
    switch (type) {
        case 'comment_post': return <CommentOutlined style={{ color: '#1890ff' }} />;
        case 'reply_comment': return <MessageOutlined style={{ color: '#52c41a' }} />;
        case 'like_post': return <LikeOutlined style={{ color: '#ff4d4f' }} />;
        case 'share_post': return <ShareAltOutlined style={{ color: '#722ed1' }} />;
        case 'new_post': return <FileAddOutlined style={{ color: '#fa8c16' }} />;
        case 'new_comment': return <BellOutlined style={{ color: '#13c2c2' }} />;
        case 'edit_post': return <EditOutlined style={{ color: '#1890ff' }} />;
        case 'delete_post': return <DeleteOutlined style={{ color: 'var(--accent-danger)' }} />;
        case 'delete_comment': return <DeleteOutlined style={{ color: 'var(--accent-danger)' }} />;
        case 'admin_edit_post': return <EditOutlined style={{ color: '#fa8c16' }} />;
        case 'admin_delete_post': return <DeleteOutlined style={{ color: 'var(--accent-danger)' }} />;
        case 'post_subscribed_delete': return <DeleteOutlined style={{ color: 'var(--accent-danger)' }} />;
        case 'suggestion_status_rejected': return <MinusCircleOutlined style={{ color: '#ff4d4f' }} />;
        case 'suggestion_status_adopted': return <CheckCircleOutlined style={{ color: '#52c41a' }} />;
        case 'suggestion_status_not_adopted': return <CloseCircleOutlined style={{ color: '#fa8c16' }} />;
        case 'suggestion_status_in_progress': return <ClockCircleOutlined style={{ color: '#1677ff' }} />;
        case 'bug_status_closed': return <SettingOutlined style={{ color: '#52c41a' }} />;
        case 'bug_status_open': return <SettingOutlined style={{ color: '#fa8c16' }} />;
        case 'bug_status_not_exist': return <CloseCircleOutlined style={{ color: '#ff4d4f' }} />;
        case 'bug_status_cannot_reproduce': return <QuestionCircleOutlined style={{ color: '#fa8c16' }} />;
        case 'bug_status_unclear': return <ClockCircleOutlined style={{ color: '#1677ff' }} />;
        case 'bug_status_not_a_bug': return <MinusCircleOutlined style={{ color: '#ff4d4f' }} />;
        case 'qa_status_resolved': return <CheckCircleOutlined style={{ color: '#52c41a' }} />;
        case 'qa_status_open': return <QuestionCircleOutlined style={{ color: '#fa8c16' }} />;
        case 'help_status_solved': return <CheckCircleOutlined style={{ color: '#52c41a' }} />;
        case 'help_status_unsolved': return <QuestionCircleOutlined style={{ color: '#1890ff' }} />;
        case 'discussion_status_open': return <ClockCircleOutlined style={{ color: '#1677ff' }} />;
        case 'discussion_status_closed': return <CheckCircleOutlined style={{ color: '#52c41a' }} />;
        case 'priority_changed': return <EditOutlined style={{ color: '#722ed1' }} />;
        case 'producer_read_post': return <EyeOutlined style={{ color: '#52c41a' }} />;
        default: return <BellOutlined />;
    }
}

export const DELETE_NOTIFICATION_TYPES = [
    'delete_post',
    'admin_delete_post',
    'post_subscribed_delete',
    'delete_comment',
] as const;

export interface NotificationClickAction {
    /** 是否跳转帖子详情 */
    navigate: boolean;
    /** 是否按 postId 批量标记已读（帖级通知） */
    markReadByPost: boolean;
    /** 单条标记已读的通知 id（无 postId 时使用） */
    markReadId?: string;
}

/**
 * 通知点击行为：只有「非删帖类型 + 非空 postId」才跳转；
 * 删帖类型一律不跳转；无 postId 的通知点击只标记本条已读。
 */
export function resolveNotificationClick(
    item: Pick<ForumNotification, '_id' | 'postId' | 'type'>,
): NotificationClickAction {
    const hasPostId = typeof item.postId === 'string' && item.postId.length > 0;
    const isDeleteType = (DELETE_NOTIFICATION_TYPES as readonly string[]).indexOf(item.type) !== -1;
    if (hasPostId && !isDeleteType) {
        return { navigate: true, markReadByPost: true };
    }
    if (hasPostId) {
        return { navigate: false, markReadByPost: true };
    }
    return { navigate: false, markReadByPost: false, markReadId: item._id };
}

export function formatTime(ts: number): string {
    const diff = Date.now() - ts;
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return t(ForumLanguageKey.MomentAgo);
    if (minutes < 60) return t(ForumLanguageKey.MomentMinute, String(minutes));
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return t(ForumLanguageKey.MomentHour, String(hours));
    const days = Math.floor(hours / 24);
    if (days < 30) return t(ForumLanguageKey.MomentDay, String(days));
    return new Date(ts).toLocaleDateString();
}
