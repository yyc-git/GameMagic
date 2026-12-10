/* ==================== 论坛核心类型 ==================== */

/** 论坛用户资料 */
export interface ForumUser {
    _id?: string;
    username: string;
    displayName: string;
    role: 'user' | 'admin' | 'moderator';
    postCount: number;
    commentCount: number;
    createdAt: number;
    /** 用户名的中英文翻译版本，如 { zh: '小明', en: 'Xiao Ming' } */
    translatedName?: Record<string, string>;
}

/** 标签 */
export interface ForumTag {
    _id?: string;
    name: string;
    color: string;
    description: string;
    sortOrder: number;
    postCount: number;
}

/** Bug 状态 */
export type BugStatus = 'open' | 'closed' | 'not-exist' | 'cannot-reproduce' | 'unclear' | 'not-a-bug' | null;

/** 问答状态 */
export type QaStatus = 'open' | 'resolved' | null;

/** 建议状态 */
export type SuggestionStatus = 'adopted' | 'not-adopted' | 'rejected' | 'in-progress' | null;

/** 帖子优先级 */
export type PostPriority = 'low' | 'medium' | 'high';

/** 求助状态 */
export type HelpStatus = 'solved' | 'unsolved' | null;

/** 讨论帖状态：开放中 / 已关闭（仅讨论分区） */
export type DiscussionStatus = 'open' | 'closed';

/** 点赞记录 */
export interface ForumLike {
    _id?: string;
    postId: string;
    username: string;
    createdAt: number;
}

/** 订阅记录 */
export interface ForumSubscription {
    _id?: string;
    postId: string;
    username: string;
    createdAt: number;
}

/** 双语字段 */
export interface BilingualFields {
    titleEn?: string;
    contentEn?: string;
    contentPreviewEn?: string;
    contentLang?: 'zh' | 'en';
}

/** 帖子 */
export interface ForumPost extends BilingualFields {
    _id?: string;
    title: string;
    content: string;
    contentPreview: string;
    contentType?: 'markdown' | 'html';
    authorId: string;
    authorName: string;
    tagId: string;
    tagName: string;
    isPinned: boolean;
    isEssence: boolean;
    bugStatus: BugStatus;
    qaStatus: QaStatus;
    suggestionStatus?: SuggestionStatus;
    helpStatus?: HelpStatus;
    /** 讨论帖状态：仅讨论分区有效，缺失视为开放中 */
    discussionStatus?: DiscussionStatus;
    /** 优先级：仅建议/Bug 分区有效，默认为 low */
    priority?: PostPriority;
    /** 数值排序分 = priorityWeight * 10^13 + createdAt，用于正确排序（避免字符串排序问题） */
    sortScore?: number;
    viewCount: number;
    commentCount: number;
    likeCount: number;
    imageIds: string[];
    createdAt: number;
    updatedAt: number;
    lastReplyAt: number;
    /** 制作人是否已阅读（仅 bug/建议分区；管理员发帖不设置该字段） */
    readByAdmin?: boolean;
    /** 最后编辑者用户名（仅作者以外的人编辑时设置） */
    lastEditedBy?: string;
    /** 编辑后自动剔除所有评论（管理员专用，持久属性） */
    clearCommentsOnEdit?: boolean;
}

/** 评论 */
export interface ForumComment {
    _id?: string;
    postId: string;
    authorId: string;
    authorName: string;
    content: string;
    contentType?: 'markdown' | 'html';
    parentId: string | null;
    replyToUserId: string | null;
    replyToUserName: string | null;
    createdAt: number;
    /** 英文翻译版内容 */
    contentEn?: string;
    /** 原文语言 */
    contentLang?: 'zh' | 'en';
}

/** 搜索索引 */
export interface ForumSearchIndex {
    _id?: string;
    postId: string;
    keywords: string;
    weight: number;
    createdAt: number;
}

/** 通知 */
export interface ForumNotification {
    _id?: string;
    type: 'reply_comment' | 'comment_post' | 'like_post' | 'share_post' | 'new_post' | 'new_comment' | 'edit_post' | 'delete_post' | 'delete_comment' | 'admin_edit_post' | 'admin_delete_post' | 'post_subscribed_comment' | 'post_subscribed_edit' | 'post_subscribed_delete' | 'suggestion_status_rejected' | 'suggestion_status_adopted' | 'suggestion_status_not_adopted' | 'suggestion_status_in_progress' | 'bug_status_closed' | 'bug_status_open' | 'bug_status_not_exist' | 'bug_status_cannot_reproduce' | 'bug_status_unclear' | 'bug_status_not_a_bug' | 'qa_status_resolved' | 'qa_status_open' | 'help_status_solved' | 'help_status_unsolved' | 'discussion_status_open' | 'discussion_status_closed' | 'priority_changed' | 'producer_read_post';
    targetUsername: string;
    sourceUsername: string;
    postId: string;
    postTitle: string;
    commentId?: string;
    /** 评论内容预览（用于 comment_post/reply_comment/new_comment 类型） */
    commentPreview?: string;
    /** 帖文标题的另一种语言翻译（如原文为英文时存中文翻译） */
    postTitleEn?: string;
    /** 评论预览的另一种语言翻译 */
    commentPreviewEn?: string;
    /** 原文语言标记（zh/en），用于通知列表按界面语言选择显示原文或翻译版 */
    contentLang?: 'zh' | 'en';
    isRead: boolean;
    createdAt: number;
}

/** 通知列表查询 */
export interface NotificationListQuery {
    username: string;
    page?: number;
    pageSize?: number;
    unreadOnly?: boolean;
}

export interface NotificationListResult {
    notifications: ForumNotification[];
    total: number;
    page: number;
    pageSize: number;
}

/** 图片元数据 */
export interface ForumImage {
    _id?: string;
    uploaderId: string;
    postId: string;
    fileID: string;
    width: number;
    height: number;
    size: number;
    createdAt: number;
}

/* ==================== 请求/响应类型 ==================== */

export interface CreatePostRequest extends BilingualFields {
    title: string;
    content: string;
    tagId: string;
    bugStatus?: BugStatus;
    qaStatus?: QaStatus;
    suggestionStatus?: SuggestionStatus;
    helpStatus?: HelpStatus;
    discussionStatus?: DiscussionStatus;
    /** 优先级（仅建议/Bug 分区有效），默认为 'low' */
    priority?: PostPriority;
    contentType?: 'markdown' | 'html';
    /** 编辑后自动剔除所有评论（仅管理员） */
    clearCommentsOnEdit?: boolean;
}

export interface UpdatePostRequest extends Partial<BilingualFields> {
    title?: string;
    content?: string;
    tagId?: string;
    bugStatus?: BugStatus;
    qaStatus?: QaStatus;
    suggestionStatus?: SuggestionStatus;
    helpStatus?: HelpStatus;
    discussionStatus?: DiscussionStatus;
    /** 优先级 */
    priority?: PostPriority;
    contentType?: 'markdown' | 'html';
    /** 需要从数据库中删除的双语字段名列表 */
    deleteFields?: string[];
    /** 编辑后自动剔除所有评论（仅管理员） */
    clearCommentsOnEdit?: boolean;
}

export interface CreateCommentRequest {
    postId: string;
    content: string;
    parentId?: string | null;
    replyToUserId?: string | null;
    replyToUserName?: string | null;
    /** 英文翻译版内容 */
    contentEn?: string;
    /** 原文语言 */
    contentLang?: 'zh' | 'en';
}

export interface PostListQuery {
    tagId?: string;
    tagName?: string;
    bugStatus?: BugStatus;
    qaStatus?: QaStatus;
    suggestionStatus?: SuggestionStatus;
    helpStatus?: HelpStatus;
    discussionStatus?: DiscussionStatus;
    page?: number;
    pageSize?: number;
    searchQuery?: string;
    authorName?: string;
    /** 按作者 ID 排除（仅调用方显式开启；缺字段的帖子不会命中 $nin） */
    excludeAuthorIds?: string[];
    isPinned?: boolean;
    isEssence?: boolean;
    orderBy?: string;
    orderDir?: 'asc' | 'desc';
}

export interface PostListResult {
    posts: ForumPost[];
    total: number;
    page: number;
    pageSize: number;
}

export interface CommentListQuery {
    postId: string;
    page?: number;
    pageSize?: number;
}

export interface CommentListResult {
    comments: ForumComment[];
    total: number;
    page: number;
    pageSize: number;
}

export type SortField = 'createdAt' | 'lastReplyAt' | 'viewCount';

/* ==================== 预设标签 ==================== */
export const PRESET_TAGS: Array<{
    name: string;
    color: string;
    description: string;
    sortOrder: number;
}> = [
    { name: '公告', color: '#e06c75', description: '官方公告', sortOrder: 0 },
    { name: '资源', color: '#56b6c2', description: '资源分享', sortOrder: 1 },
    { name: '讨论', color: '#61afef', description: '游戏讨论', sortOrder: 2 },
    { name: '攻略', color: '#98c379', description: '攻略分享', sortOrder: 3 },
    { name: '展示', color: '#c678dd', description: '作品展示', sortOrder: 4 },
    { name: '建议', color: '#d19a66', description: '功能建议', sortOrder: 5 },
    { name: 'bug', color: '#be5046', description: 'Bug 报告', sortOrder: 6 },
    { name: '问答', color: '#52c41a', description: '提问回答', sortOrder: 7 },
    { name: '求助', color: '#e06c75', description: '求助讨论', sortOrder: 8 },
];

import { getCollectionName } from '../api/config';

export const COLLECTION_NAMES = {
    forum_users: getCollectionName('forum_users'),
    forum_tags: getCollectionName('forum_tags'),
    forum_posts: getCollectionName('forum_posts'),
    forum_comments: getCollectionName('forum_comments'),
    forum_search_index: getCollectionName('forum_search_index'),
    forum_images: getCollectionName('forum_images'),
    forum_likes: getCollectionName('forum_likes'),
    forum_notifications: getCollectionName('forum_notifications'),
    forum_subscriptions: getCollectionName('forum_subscriptions'),
} as const;
