/**
 * 论坛数据服务层 — 封装 CloudBase 各集合的 CRUD 操作
 */
import { ensureDB, getCurrentUID, ensureCollection, getApp } from './cloudbase';
import { collectPostIds, filterNotifications, lookupLivePostIds, withTimeout } from './notificationPostFilter';

/** 兼容既有调用方（imageService / searchService / authSlice） */
export { withTimeout } from './notificationPostFilter';
import type {
    ForumUser, ForumTag, ForumPost, ForumComment,
    ForumLike, ForumSubscription, ForumNotification, CreatePostRequest, CreateCommentRequest,
    PostListQuery, PostListResult, CommentListQuery,
    CommentListResult, NotificationListQuery, NotificationListResult,
    UpdatePostRequest, BugStatus, QaStatus,
    SuggestionStatus, HelpStatus, PostPriority, DiscussionStatus,
} from '../types';
import { COLLECTION_NAMES } from '../types';
import { detectLanguage, translateText } from './translateService';
import { isAdmin, ADMIN_USERNAME } from '../constants';
import { isPriorityTagName } from '../utils/postPriority';
import { DISCUSSION_TAG_NAME } from '../utils/discussionStatus';

/** 批量操作超时（比默认 10s 更长，应对批量逐条处理场景） */
const BATCH_TIMEOUT = 30000;

/** 云函数通知操作超时（超时按失败处理，绝不挂住业务主流程） */
const NOTIFY_CLOUD_TIMEOUT = 10000;

/** 同一用户重复提交幂等窗口：5 分钟 */
export const POST_DUP_WINDOW_MS = 5 * 60 * 1000;

/** 发帖限流：10 分钟最多 2 个帖子 */
export const POST_RATE_WINDOW_MS = 10 * 60 * 1000;
export const POST_RATE_MAX = 2;

/** 评论限流：10 分钟最多 5 条评论 */
export const COMMENT_RATE_WINDOW_MS = 10 * 60 * 1000;
export const COMMENT_RATE_MAX = 5;

/** 通知读取批大小（帖子反查 / 未读扫描 / 本地清理） */
const NOTIFICATION_SCAN_BATCH = 100;

/** 通知列表单次请求最多扫描的原始批次数（防全表扫，正常翻页远小于此值） */
const MAX_PAGE_SCAN_BATCHES = 100;

/** 未读计数最多扫描的原始通知条数；超过则按已扫描到的死通知数做保守回退 */
const UNREAD_SCAN_LIMIT = 500;

/** 未读计数扫描批大小 */
const UNREAD_SCAN_BATCH = 100;

/** 本地清理单批条数（与服务端/脚本口径一致） */
const DELETE_BATCH_SIZE = 100;

/** 本地清理最多批次（防死循环，5000 条封顶） */
const MAX_DELETE_BATCHES = 50;

/* ==================== 用户 ==================== */

export async function getForumUser(username: string): Promise<ForumUser | null> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_users)
        .where({ username })
        .get());
    const data = res.data as ForumUser[];
    return data.length > 0 ? data[0] : null;
}

export async function createForumUser(username: string): Promise<ForumUser> {
    const db = await ensureDB();
    const now = Date.now();

    // 幂等性检查：用户名已存在时直接返回，不重复创建
    const existing = await getForumUser(username);
    if (existing) {
        return existing;
    }

    // 尝试翻译用户名（zh→en），翻译失败不阻塞创建
    let translatedName: Record<string, string> | undefined;
    try {
        const lang = detectLanguage(username);
        if (lang === 'zh') {
            const enName = await translateText(username, 'zh', 'en');
            translatedName = { zh: username, en: enName };
        } else {
            // 英文用户名无需翻译，只存 en 字段避免冗余 zh 存储
            translatedName = { en: username };
        }
    } catch (err) {
        console.warn('[createForumUser] translate failed for', username, err);
        // 翻译失败时不阻塞创建，translatedName 保持 undefined
    }

    const user: ForumUser = {
        username,
        displayName: username,
        role: 'user',
        postCount: 0,
        commentCount: 0,
        createdAt: now,
        translatedName,
    };
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_users).add(user));
    return { ...user, _id: res.id };
}

export async function ensureForumUser(username: string): Promise<ForumUser> {
    const existing = await getForumUser(username);
    if (existing) return existing;
    return createForumUser(username);
}

/**
 * D10：首次 admin 登录成功后幂等 upsert `role='admin'` 的用户记录。
 * 新空集合下 isAdminUser() 首次为 false；登录后补一条，使其后续成立。
 */
export async function ensureAdminUser(): Promise<void> {
    const db = await ensureDB();
    const existing = await getForumUser(ADMIN_USERNAME);
    if (existing) {
        if (existing.role !== 'admin' && existing._id) {
            await withTimeout(db.collection(COLLECTION_NAMES.forum_users)
                .doc(existing._id)
                .update({ role: 'admin' }));
        }
        return;
    }
    const user: ForumUser = {
        username: ADMIN_USERNAME,
        displayName: ADMIN_USERNAME,
        role: 'admin',
        postCount: 0,
        commentCount: 0,
        createdAt: Date.now(),
    };
    await withTimeout(db.collection(COLLECTION_NAMES.forum_users).add(user));
}

export async function incrementUserPostCount(username: string): Promise<void> {
    const db = await ensureDB();
    const user = await getForumUser(username);
    if (!user?._id) return;
    await withTimeout(db.collection(COLLECTION_NAMES.forum_users)
        .doc(user._id)
        .update({ postCount: db.command.inc(1) }));
}

export async function incrementUserCommentCount(username: string): Promise<void> {
    const db = await ensureDB();
    const user = await getForumUser(username);
    if (!user?._id) return;
    await withTimeout(db.collection(COLLECTION_NAMES.forum_users)
        .doc(user._id)
        .update({ commentCount: db.command.inc(1) }));
}

/* ==================== 标签 ==================== */

export async function getAllTags(): Promise<ForumTag[]> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_tags)
        .orderBy('sortOrder', 'asc')
        .get());
    let tags = res.data as ForumTag[];

    // 按 name 去重（安全保障，防止遗留的重复标签数据造成 UI 异常）
    // 只保留每个 name 的最后一次出现，以获取最新的 postCount 等元数据
    {
        const seenNames = new Set<string>();
        const unique: ForumTag[] = [];
        // 反向遍历，保留最后出现的
        for (let i = tags.length - 1; i >= 0; i--) {
            if (!seenNames.has(tags[i].name)) {
                seenNames.add(tags[i].name);
                unique.unshift(tags[i]); // 保持原始顺序
            }
        }
        tags = unique;
    }

    // 对每个标签查询实际帖子数（排除已删除帖子），避免缓存不准确
    for (const tag of tags) {
        try {
            const whereClause: any = { tagId: tag._id };
            if (tag.name === 'bug') {
                // 只统计进行中的 bug（open）
                whereClause.bugStatus = 'open';
            }
            if (tag.name === '问答') {
                whereClause.qaStatus = db.command.neq('resolved');
            }
            if (tag.name === '建议') {
                // 只统计待审核（not-adopted）与进行中（in-progress）
                whereClause.suggestionStatus = db.command.in(['not-adopted', 'in-progress']);
            }
            if (tag.name === '求助') {
                whereClause.helpStatus = db.command.neq('solved');
            }
            if (tag.name === '讨论') {
                // 只统计开放中的讨论（缺 discussionStatus 字段的存量帖视为开放中）
                whereClause.discussionStatus = db.command.neq('closed');
            }
            const countRes = await withTimeout(db.collection(COLLECTION_NAMES.forum_posts)
                .where(whereClause)
                .count());
            tag.postCount = countRes.total || 0;
        } catch (_e) {
            // keep cached postCount
        }
    }
    return tags;
}

export async function getTagByName(name: string): Promise<ForumTag | null> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_tags)
        .where({ name })
        .get());
    const data = res.data as ForumTag[];
    return data.length > 0 ? data[0] : null;
}

export async function getTagById(id: string): Promise<ForumTag | null> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_tags)
        .doc(id)
        .get());
    // doc().get() 可能返回单个对象而非数组，统一解包
    const raw = res.data;
    const data: ForumTag[] = Array.isArray(raw) ? raw : [raw].filter(Boolean);
    if (data.length === 0) return null;
    return data[0];
}

export async function incrementTagPostCount(tagId: string): Promise<void> {
    const db = await ensureDB();
    await withTimeout(db.collection(COLLECTION_NAMES.forum_tags)
        .doc(tagId)
        .update({ postCount: db.command.inc(1) }));
}

/* ==================== Admin Helper ==================== */

async function isAdminUser(username: string): Promise<boolean> {
    try {
        const user = await getForumUser(username);
        return user?.role === 'admin';
    } catch {
        return false;
    }
}

async function getAllAdminUsernames(excludeUsername?: string): Promise<string[]> {
    try {
        const db = await ensureDB();
        const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_users)
            .where({ role: 'admin' })
            .get());
        const data = res.data as ForumUser[];
        return data
            .filter((u) => u.username !== excludeUsername)
            .map((u) => u.username);
    } catch {
        return [];
    }
}

/**
 * 通知所有其他管理员（fire-and-forget）
 * @param skipIfSourceIsAdmin 为 true 时，如果 sourceUsername 本身就是管理员则不通知（避免管理员收到自身操作通知）
 * @param excludeUsernames 需要跳过的用户名列表（已被个人通知覆盖的管理员，避免重复通知）
 */
function notifyOtherAdmins(
    type: ForumNotification['type'],
    sourceUsername: string,
    postId: string,
    postTitle: string,
    commentId?: string,
    commentPreview?: string,
    skipIfSourceIsAdmin: boolean = false,
    excludeUsernames?: string[],
    postTitleEn?: string,
    commentPreviewEn?: string,
    contentLang?: 'zh' | 'en',
    knownAdminUsernames?: string[],
): void {
    const doNotify = async () => {
        try {
            if (skipIfSourceIsAdmin) {
                const isAdmin = await isAdminUser(sourceUsername).catch(() => false);
                if (isAdmin) {
                    return;
                }
            }
            const adminUsernames = knownAdminUsernames
                ? knownAdminUsernames.filter((username) => username !== sourceUsername)
                : await getAllAdminUsernames(sourceUsername).catch(() => []);
            const skipSet = new Set(excludeUsernames ?? []);
            for (const admin of adminUsernames) {
                if (skipSet.has(admin)) {
                    continue;
                }
                createNotification(type, admin, sourceUsername, postId, postTitle, commentId, commentPreview, postTitleEn, commentPreviewEn, contentLang).catch(() => {});
            }
        } catch (_e) {
            // best-effort: 通知失败不影响主操作
        }
    };
    doNotify();
}

/* ==================== 帖子 ==================== */

/**
 * 计算数值排序分 (sortScore)：
 * priorityWeight * 10^13 + createdAt
 * 使得 high(3) > medium(2) > low(1) > null(0)，同优先级内按 createdAt 排序
 */
function computeSortScore(priority: string | undefined | null, createdAt: number): number {
    const priorityWeight: Record<string, number> = { high: 3, medium: 2, low: 1 };
    const weight = priority ? (priorityWeight[priority] || 0) : 0;
    return weight * 10000000000000 + createdAt;
}

/** 幂等比较用正文规范化：剥离 <img> 标签、压缩空白、去首尾 */
function normalizeContentForDup(content: string): string {
    return String(content || '')
        .replace(/<img[^>]*>/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function isSamePostContent(post: ForumPost, title: string, normalizedContent: string, tagId: string, tagName: string): boolean {
    // 存量帖子缺 tagId 字段，按 tagName 兜底判同分区
    const sameTag = String(post.tagId || '') === String(tagId || '')
        || (post.tagName && post.tagName === tagName);
    return String(post.title || '').trim() === String(title || '').trim()
        && sameTag
        && normalizeContentForDup(String(post.content || '')) === normalizedContent;
}

async function listRecentPostsByAuthor(authorName: string, sinceMs: number): Promise<ForumPost[]> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_posts)
        .where({ authorName, createdAt: db.command.gt(sinceMs) })
        .limit(20)
        .get());
    return (res.data || []) as ForumPost[];
}

async function listRecentCommentsByAuthor(authorName: string, sinceMs: number): Promise<ForumComment[]> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_comments)
        .where({ authorName, createdAt: db.command.gt(sinceMs) })
        .limit(20)
        .get());
    return (res.data || []) as ForumComment[];
}

function buildRateLimitError(kind: string, max: number, windowMs: number, oldestMs: number, now: number): Error {
    const windowMin = Math.round(windowMs / 60000);
    const waitMin = Math.max(1, Math.ceil((Number(oldestMs || now) + windowMs - now) / 60000));
    return new Error(`${kind}过于频繁：${windowMin} 分钟内最多 ${max} 条，请 ${waitMin} 分钟后再试`);
}

export async function createPost(req: CreatePostRequest, authorName: string): Promise<ForumPost> {
    const db = await ensureDB();
    const uid = await getCurrentUID();
    const now = Date.now();
    const contentPreview = req.content.replace(/[#*`>\-\[\]()!~]/g, '').slice(0, 200);
    const tag = await getTagById(req.tagId);
    if (!tag) {
        throw new Error(`无效的帖子标签: ${req.tagId}`);
    }
    const isBugOrSuggestion = isPriorityTagName(tag?.name);
    const isDiscussion = tag?.name === DISCUSSION_TAG_NAME;
    // 状态不变量：非管理员不能持有 >low 的 bug/建议 帖优先级（UI 隐藏入口之外的兜底）
    const effectivePriority: PostPriority = (isBugOrSuggestion && !isAdmin(authorName))
        ? 'low'
        : (req.priority || 'low');
    // B6: 自动生成 contentPreviewEn fallback（与 updatePost 一致）
    const contentPreviewEn = req.contentPreviewEn !== undefined
        ? req.contentPreviewEn
        : req.contentEn !== undefined
            ? req.contentEn.replace(/[#*`>\-\[\]()!~]/g, '').slice(0, 200)
            : undefined;

    // 幂等：同用户 5 分钟内同标题 + 同正文（剥离图片）→ 返回既有帖，不写库、不计数、不发通知
    const recentPosts = await listRecentPostsByAuthor(authorName, now - POST_RATE_WINDOW_MS);
    const normalizedContent = normalizeContentForDup(req.content);
    const duplicate = recentPosts.find((row) =>
        now - Number(row.createdAt || 0) <= POST_DUP_WINDOW_MS
        && isSamePostContent(row, req.title, normalizedContent, req.tagId, tag.name));
    if (duplicate) {
        return duplicate;
    }
    // 限流：窗口内既有记录数达到上限 → 拒绝（幂等命中已提前返回，不占配额）
    if (recentPosts.length >= POST_RATE_MAX) {
        const oldest = Math.min(...recentPosts.map((row) => Number(row.createdAt || now)));
        throw buildRateLimitError('发帖', POST_RATE_MAX, POST_RATE_WINDOW_MS, oldest, now);
    }

    const post: ForumPost = {
        title: req.title,
        content: req.content,
        contentPreview,
        authorId: uid,
        authorName,
        tagId: req.tagId,
        tagName: tag?.name || '',
        isPinned: false,
        isEssence: false,
        bugStatus: req.bugStatus || null,
        qaStatus: req.qaStatus || null,
        suggestionStatus: req.suggestionStatus || null,
        helpStatus: req.helpStatus || null,
        // 讨论帖默认开放中；非讨论分区不写该字段
        ...(isDiscussion && { discussionStatus: req.discussionStatus || 'open' }),
        priority: effectivePriority,
        sortScore: computeSortScore(effectivePriority, now),
        viewCount: 0,
        commentCount: 0,
        likeCount: 0,
        imageIds: [],
        clearCommentsOnEdit: req.clearCommentsOnEdit || false,
        createdAt: now,
        updatedAt: now,
        lastReplyAt: now,
        // 玩家发 bug/建议帖 → 制作人未查看（管理员自己发帖不设置该字段）
        ...(isBugOrSuggestion && !isAdmin(authorName) && { readByAdmin: false }),
        // 双语翻译字段（如果存在则透传）
        ...(req.titleEn !== undefined && { titleEn: req.titleEn }),
        ...(req.contentEn !== undefined && { contentEn: req.contentEn }),
        ...(contentPreviewEn !== undefined && { contentPreviewEn }),
        ...(req.contentLang !== undefined && { contentLang: req.contentLang }),
    };
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).add(post));
    const newPost: ForumPost = { ...post, _id: res.id };

    // 确保 forum_user 记录存在再更新计数
    await ensureForumUser(authorName);
    await incrementUserPostCount(authorName);
    await incrementTagPostCount(req.tagId);

    // 🔔 通知所有管理员有新帖（包括管理员发帖时也通知其他管理员）
    notifyOtherAdmins('new_post', authorName, newPost._id!, newPost.title, undefined, undefined, false, undefined, newPost.titleEn, undefined, newPost.contentLang);

    return newPost;
}

export async function getPostById(id: string): Promise<ForumPost | null> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_posts)
        .doc(id)
        .get());
    // doc().get() 可能返回单个对象而非数组，统一解包
    const raw = res.data;
    const data: ForumPost[] = Array.isArray(raw) ? raw : [raw].filter(Boolean);
    if (data.length === 0) return null;
    return data[0];
}

export async function incrementPostViewCount(id: string): Promise<void> {
    const db = await ensureDB();
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts)
        .doc(id)
        .update({ viewCount: db.command.inc(1) }));
}

/** 管理员阅读帖子后标记为已读，并通知发帖人 */
export async function markAsReadByAdmin(id: string, adminUsername: string): Promise<void> {
    const db = await ensureDB();
    const post = await getPostById(id);
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update({ readByAdmin: true }));
    // 通知发帖人
    if (post && post.authorName !== adminUsername) {
        createNotification('producer_read_post', post.authorName, adminUsername, id, post.title, undefined, undefined, post.titleEn).catch(() => {});
    }
}

export async function updatePost(id: string, req: UpdatePostRequest, editorUsername: string, clearTranslations?: boolean): Promise<ForumPost | null> {
    const db = await ensureDB();
    const existing = await getPostById(id);
    const updateData: Record<string, unknown> = {};
    if (req.clearCommentsOnEdit !== undefined) updateData.clearCommentsOnEdit = req.clearCommentsOnEdit;
    if (req.title !== undefined) updateData.title = req.title;
    if (req.content !== undefined) {
        updateData.content = req.content;
        updateData.contentPreview = req.content.replace(/[#*`>\-\[\]()!~]/g, '').slice(0, 200);
    }
    let targetTagName = existing?.tagName;
    if (req.tagId !== undefined) {
        const tag = await getTagById(req.tagId);
        if (!tag) {
            throw new Error(`无效的帖子标签: ${req.tagId}`);
        }
        updateData.tagId = req.tagId;
        targetTagName = tag.name;
        updateData.tagName = targetTagName;
    }
    if (req.bugStatus !== undefined) updateData.bugStatus = req.bugStatus;
    if (req.qaStatus !== undefined) updateData.qaStatus = req.qaStatus;
    if (req.suggestionStatus !== undefined) updateData.suggestionStatus = req.suggestionStatus;
    if (req.helpStatus !== undefined) updateData.helpStatus = req.helpStatus;
    if (targetTagName === DISCUSSION_TAG_NAME && req.discussionStatus !== undefined) updateData.discussionStatus = req.discussionStatus;
    // 状态不变量：非管理员不得设置/改动 bug/建议 帖优先级
    if (isPriorityTagName(targetTagName) && !isAdmin(editorUsername)) {
        // 原帖也在这两个分区 → 保留原值（如管理员设置过的优先级）；其它分区改进来 → 回落 low
        if (!isPriorityTagName(existing?.tagName)) {
            const createdAt = existing?.createdAt || Date.now();
            updateData.priority = 'low';
            updateData.sortScore = computeSortScore('low', createdAt);
        }
    } else if (req.priority !== undefined) {
        updateData.priority = req.priority;
        // 重新计算 sortScore（需要读取原有帖子的 createdAt）
        const createdAt = existing?.createdAt || Date.now();
        updateData.sortScore = computeSortScore(req.priority, createdAt);
    }
    if (req.titleEn !== undefined) updateData.titleEn = req.titleEn;
    if (req.contentEn !== undefined) {
        updateData.contentEn = req.contentEn;
        updateData.contentPreviewEn = req.contentEn.replace(/[#*`>\-\[\]()!~]/g, '').slice(0, 200);
    }
    if (req.contentLang !== undefined) updateData.contentLang = req.contentLang;
    // B2 修复：内容/标题确实变更但本次翻译失败 → 删除旧译文，避免展示过期数据
    if (clearTranslations) {
        const titleChanged = req.title !== undefined && existing !== null && req.title !== existing.title;
        const contentChanged = req.content !== undefined && existing !== null && req.content !== existing.content;
        if (titleChanged && req.titleEn === undefined) {
            updateData.titleEn = db.command.remove();
        }
        if (contentChanged && req.contentEn === undefined) {
            updateData.contentEn = db.command.remove();
            updateData.contentPreviewEn = db.command.remove();
        }
    }
    // B2: 处理删除标记 — 用 db.command.delete() 清除数据库中对应的字段
    if (req.deleteFields && req.deleteFields.length > 0) {
        for (const field of req.deleteFields) {
            updateData[field] = db.command.remove();
            if (field === 'contentEn') {
                updateData.contentPreviewEn = db.command.remove();
            }
        }
    }
    // 记录最后编辑者（任何人编辑都记录）
    if (existing) {
        updateData.lastEditedBy = editorUsername;
    }
    updateData.updatedAt = Date.now();

    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update(updateData));
    // 🔔 编辑帖子时通知帖子作者和所有管理员
    const post = await getPostById(id);
    if (post && post.authorName !== editorUsername) {
        createNotification('edit_post', post.authorName, editorUsername, id, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        notifyOtherAdmins('admin_edit_post', editorUsername, id, post.title, undefined, undefined, false, undefined, post.titleEn, undefined, post.contentLang);
    }
    // 🔔 订阅通知：通知所有订阅者（排除编辑者本人）
    if (post) {
        notifySubscribers('post_subscribed_edit', editorUsername, id, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang);
    }

    // clearCommentsOnEdit 开关：若本次编辑后该帖的开关为 true，则删除该帖所有评论并重置评论数
    const effectiveClear = req.clearCommentsOnEdit !== undefined
        ? req.clearCommentsOnEdit
        : (existing?.clearCommentsOnEdit ?? false);
    if (effectiveClear) {
        await deleteCommentsByPostId(id);
        await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update({ commentCount: 0 }));
    }

    return getPostById(id);
}

/**
 * 删除指定帖子的所有评论（fire the relevant cleanup，忽略失败）。
 * 供 "编辑后自动剔除所有评论" 开关使用。
 */
export async function deleteCommentsByPostId(postId: string): Promise<void> {
    const db = await ensureDB();
    const allRes = await withTimeout(
        db.collection(COLLECTION_NAMES.forum_comments)
            .where({ postId })
            .limit(1000)
            .get(),
    );
    const comments = allRes.data as ForumComment[];
    for (const comment of comments) {
        if (comment._id) {
            await withTimeout(db.collection(COLLECTION_NAMES.forum_comments).doc(comment._id).remove()).catch(() => {});
        }
    }
}

export async function setPostPinned(id: string, pinned: boolean): Promise<void> {
    const db = await ensureDB();
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update({ isPinned: pinned }));
}

export async function setPostEssence(id: string, essence: boolean): Promise<void> {
    const db = await ensureDB();
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update({ isEssence: essence }));
}

export async function setBugStatus(id: string, status: BugStatus, operatorUsername: string): Promise<void> {
    if (!status) return;
    const db = await ensureDB();
    const updateData: Record<string, unknown> = { bugStatus: status };
    // 非作者操作时记录最后编辑者
    const existingPost = await getPostById(id);
    if (existingPost && existingPost.authorName !== operatorUsername) {
        updateData.lastEditedBy = operatorUsername;
    }
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update(updateData));
    // Notify post author, unless operator is the author
    try {
        const post = await getPostById(id);
        if (post && post.authorName && post.authorName !== operatorUsername) {
            const notifTypeMap: Record<string, ForumNotification['type']> = {
                open: 'bug_status_open',
                closed: 'bug_status_closed',
                'not-exist': 'bug_status_not_exist',
                'cannot-reproduce': 'bug_status_cannot_reproduce',
                unclear: 'bug_status_unclear',
                'not-a-bug': 'bug_status_not_a_bug',
            };
            const notifType = notifTypeMap[status as string] || 'bug_status_open';
            createNotification(notifType, post.authorName, operatorUsername, id, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        }
    } catch (_) {
        // best-effort notification
    }
}

export async function setQaStatus(id: string, status: QaStatus, operatorUsername: string): Promise<void> {
    const db = await ensureDB();
    const updateData: Record<string, unknown> = { qaStatus: status };
    const existingPost = await getPostById(id);
    if (existingPost && existingPost.authorName !== operatorUsername) {
        updateData.lastEditedBy = operatorUsername;
    }
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update(updateData));
    // Notify post author, unless operator is the author
    try {
        const post = await getPostById(id);
        if (post && post.authorName && post.authorName !== operatorUsername) {
            const notifType = status === 'resolved' ? 'qa_status_resolved' : 'qa_status_open';
            createNotification(notifType, post.authorName, operatorUsername, id, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        }
    } catch (_) {
        // best-effort notification
    }
}

export async function setSuggestionStatus(id: string, status: SuggestionStatus, operatorUsername: string): Promise<void> {
    const db = await ensureDB();
    const updateData: Record<string, unknown> = { suggestionStatus: status };
    const existingPost = await getPostById(id);
    if (existingPost && existingPost.authorName !== operatorUsername) {
        updateData.lastEditedBy = operatorUsername;
    }
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update(updateData));
    // Notify post author, unless operator is the author
    try {
        const post = await getPostById(id);
        if (post && post.authorName && post.authorName !== operatorUsername) {
            let notifType: ForumNotification['type'];
            if (status === 'adopted') {
                notifType = 'suggestion_status_adopted';
            } else if (status === 'not-adopted') {
                notifType = 'suggestion_status_not_adopted';
            } else if (status === 'in-progress') {
                notifType = 'suggestion_status_in_progress';
            } else {
                notifType = 'suggestion_status_rejected';
            }
            createNotification(notifType, post.authorName, operatorUsername, id, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        }
    } catch (_) {
        // best-effort notification
    }
}

export async function setHelpStatus(id: string, status: HelpStatus, operatorUsername: string): Promise<void> {
    const db = await ensureDB();
    const updateData: Record<string, unknown> = { helpStatus: status };
    const existingPost = await getPostById(id);
    if (existingPost && existingPost.authorName !== operatorUsername) {
        updateData.lastEditedBy = operatorUsername;
    }
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update(updateData));
    // Notify post author, unless operator is the author
    try {
        const post = await getPostById(id);
        if (post && post.authorName && post.authorName !== operatorUsername) {
            const notifType = status === 'solved' ? 'help_status_solved' : 'help_status_unsolved';
            createNotification(notifType, post.authorName, operatorUsername, id, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        }
    } catch (_) {
        // best-effort notification
    }
}

export async function setDiscussionStatus(id: string, status: DiscussionStatus, operatorUsername: string): Promise<void> {
    if (!status) return;
    const existingPost = await getPostById(id);
    // 状态不变量：只有发帖人本人或管理员（静态名单）能改讨论状态 → 不写、不通知
    if (!existingPost) return;
    if (existingPost.authorName !== operatorUsername && !isAdmin(operatorUsername)) return;

    const db = await ensureDB();
    const updateData: Record<string, unknown> = { discussionStatus: status };
    if (existingPost.authorName !== operatorUsername) {
        updateData.lastEditedBy = operatorUsername;
    }
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update(updateData));
    // 通知发帖人；作者自己操作不通知
    try {
        const post = await getPostById(id);
        if (post && post.authorName && post.authorName !== operatorUsername) {
            const notifType = status === 'closed' ? 'discussion_status_closed' : 'discussion_status_open';
            createNotification(notifType, post.authorName, operatorUsername, id, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        }
    } catch (_) {
        // best-effort notification
    }
}

export async function setPostPriority(id: string, priority: PostPriority, operatorUsername: string): Promise<void> {
    const db = await ensureDB();
    const existingPost = await getPostById(id);
    // 状态不变量：非管理员不得改动受控分区（bug/建议）优先级 → 直接保留原值，不写、不通知
    if (isPriorityTagName(existingPost?.tagName) && !isAdmin(operatorUsername)) {
        return;
    }
    const updateData: Record<string, unknown> = {
        priority,
        // 写 priority 的任何路径都必须同步 sortScore，否则列表「优先级」Tab 排序不生效
        sortScore: computeSortScore(priority, existingPost?.createdAt || Date.now()),
    };
    if (existingPost && existingPost.authorName !== operatorUsername) {
        updateData.lastEditedBy = operatorUsername;
    }
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).update(updateData));
    // Notify post author, unless operator is the author
    try {
        const post = await getPostById(id);
        if (post && post.authorName && post.authorName !== operatorUsername) {
            createNotification('priority_changed', post.authorName, operatorUsername, id, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        }
    } catch (_) {
        // best-effort notification
    }
}

/** 迁移现有帖子：为建议/Bug 分区缺少 priority 字段的帖子补上默认值 'low' */
export async function migrateDefaultPriority(): Promise<number> {
    const db = await ensureDB();
    const suggestionTag = await getTagByName('建议');
    const bugTag = await getTagByName('bug');
    const tagIds: string[] = [];
    if (suggestionTag?._id) tagIds.push(suggestionTag._id);
    if (bugTag?._id) tagIds.push(bugTag._id);
    if (tagIds.length === 0) return 0;

    let migratedCount = 0;
    const CHUNK_SIZE = 10;
    for (const tagId of tagIds) {
        const res = await withTimeout(
            db.collection(COLLECTION_NAMES.forum_posts)
                .where({ tagId, priority: db.command.eq(undefined) as any })
                .limit(1000)
                .get(),
        );
        const posts = res.data as ForumPost[];
        // 分块并发写入，每块 CHUNK_SIZE 条并行
        for (let i = 0; i < posts.length; i += CHUNK_SIZE) {
            const chunk = posts.slice(i, i + CHUNK_SIZE);
            await Promise.all(chunk.map(async (post) => {
                if (post._id) {
                    await withTimeout(
                        db.collection(COLLECTION_NAMES.forum_posts)
                            .doc(post._id)
                            .update({
                                priority: 'low',
                                sortScore: computeSortScore('low', post.createdAt || Date.now()),
                            }),
                    );
                    migratedCount++;
                }
            }));
        }
    }
    return migratedCount;
}

export async function deletePost(id: string, deleterUsername: string): Promise<void> {
    const db = await ensureDB();
    // 先获取帖子信息，记录 tagId 用于后续递减标签计数
    const post = await getPostById(id);
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts).doc(id).remove());
    // 删除后递减标签计数（先查当前计数，保证不低于 0）
    // CloudBase TDS 的 _id 字段不能通过 .where() 查询，必须用 .doc(id) 方式获取
    if (post?.tagId) {
        try {
            const tagRes = await withTimeout(db.collection(COLLECTION_NAMES.forum_tags).doc(post.tagId).get());
            const raw = tagRes.data;
            const tagData = Array.isArray(raw) ? raw : [raw].filter(Boolean);
            if (tagData.length > 0 && (tagData[0].postCount || 0) > 0) {
                await withTimeout(db.collection(COLLECTION_NAMES.forum_tags).doc(post.tagId).update({ postCount: db.command.inc(-1) }));
            }
        } catch (_e) {
            // 标签可能已删除，忽略
        }
    }
    // 先清理该帖既有通知，再发删帖告知；避免告知被清理，删帖告知统一不带 postId（不指向已删帖子）
    // 清理失败绝不能影响「帖子已删」这一既成事实：整体吞异常（读侧兜底 + 存量脚本兜底）
    try {
        await callNotificationCloudFunction('deleteByPost', deleterUsername, id);
    } catch (e) {
        console.warn('[notification] deleteByPost cleanup failed (post already removed, best-effort):', e);
    }
    // 🔔 删除完成后再发通知（通知帖子作者和所有管理员），postId 传空串 = 非帖级通知
    if (post && post.authorName !== deleterUsername) {
        createNotification('delete_post', post.authorName, deleterUsername, '', post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        notifyOtherAdmins('admin_delete_post', deleterUsername, '', post.title, undefined, undefined, false, undefined, post.titleEn, undefined, post.contentLang);
    }
    // 🔔 订阅通知：用真实 postId 查订阅者，但通知本身不带 postId（帖子已删），排除删除者本人
    if (post) {
        getSubscribers(id).then((subscribers) => {
            subscribers.forEach((subscriber) => {
                if (subscriber === deleterUsername) return;
                createNotification('post_subscribed_delete', subscriber, deleterUsername, '', post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
            });
        }).catch(() => {});
    }
}

export async function getPostList(query: PostListQuery): Promise<PostListResult> {
    const db = await ensureDB();
    const page = query.page || 1;
    const pageSize = query.pageSize || 20;

    let collectionQuery = db.collection(COLLECTION_NAMES.forum_posts);

    // 构建过滤条件
    const whereClause: Record<string, unknown> = {};
    if (query.tagId) whereClause.tagId = query.tagId;
    if (query.tagName) whereClause.tagName = query.tagName;
    if (query.bugStatus !== undefined) whereClause.bugStatus = query.bugStatus;
    if (query.qaStatus !== undefined) whereClause.qaStatus = query.qaStatus;
    if (query.suggestionStatus !== undefined) whereClause.suggestionStatus = query.suggestionStatus;
    if (query.helpStatus !== undefined) whereClause.helpStatus = query.helpStatus;
    if (query.discussionStatus !== undefined) {
        // open 用 neq('closed')：让缺少该字段的存量帖也命中「开放中」
        whereClause.discussionStatus = query.discussionStatus === 'open'
            ? db.command.neq('closed')
            : query.discussionStatus;
    }
    if (query.authorName) whereClause.authorName = query.authorName;
    if (query.excludeAuthorIds && query.excludeAuthorIds.length > 0) {
        // $nin：缺 authorId 字段的存量老帖不命中，仍保留；仅排除显式列出的作者
        whereClause.authorId = db.command.nin(query.excludeAuthorIds);
    }
    if (query.isPinned !== undefined) whereClause.isPinned = query.isPinned;
    if (query.isEssence !== undefined) whereClause.isEssence = query.isEssence;

    // 先查总数
    let countQuery = db.collection(COLLECTION_NAMES.forum_posts);
    if (Object.keys(whereClause).length > 0) {
        countQuery = countQuery.where(whereClause);
        collectionQuery = collectionQuery.where(whereClause);
    }

    const countRes = await withTimeout(countQuery.count());
    const total = countRes.total || 0;

    // 排序
    const orderByField = query.orderBy || 'lastReplyAt';
    const orderDir = query.orderDir === 'asc' ? 'asc' : 'desc';

    collectionQuery = collectionQuery
        .orderBy(orderByField, orderDir);
    collectionQuery = collectionQuery
        .skip((page - 1) * pageSize)
        .limit(pageSize);

    const res = await withTimeout(collectionQuery.get());
    const posts = res.data as ForumPost[];

    // 内存中把置顶帖移到前面（补偿 CloudBase 不支持 or 不稳定的二级 isPinned 排序）
    const pinned = posts.filter(p => p.isPinned);
    const normal = posts.filter(p => !p.isPinned);
    const sorted = [...pinned, ...normal];

    return { posts: sorted, total, page, pageSize };
}

/* ==================== 评论 ==================== */

export async function createComment(req: CreateCommentRequest, authorName: string): Promise<ForumComment> {
    const db = await ensureDB();
    const uid = await getCurrentUID();
    const now = Date.now();
    // 限流：10 分钟内既有评论数达到上限 → 拒绝，不写库、不计数
    const recentComments = await listRecentCommentsByAuthor(authorName, now - COMMENT_RATE_WINDOW_MS);
    if (recentComments.length >= COMMENT_RATE_MAX) {
        const oldest = Math.min(...recentComments.map((row) => Number(row.createdAt || now)));
        throw buildRateLimitError('评论', COMMENT_RATE_MAX, COMMENT_RATE_WINDOW_MS, oldest, now);
    }
    const comment: ForumComment = {
        postId: req.postId,
        authorId: uid,
        authorName,
        content: req.content,
        parentId: req.parentId || null,
        replyToUserId: req.replyToUserId || null,
        replyToUserName: req.replyToUserName || null,
        createdAt: now,
        // 双语翻译字段（如果存在则透传）
        ...(req.contentEn !== undefined && { contentEn: req.contentEn }),
        ...(req.contentLang !== undefined && { contentLang: req.contentLang }),
    };
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_comments).add(comment));

    // 原子更新帖子评论数
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts)
        .doc(req.postId)
        .update({
            commentCount: db.command.inc(1),
            lastReplyAt: now,
        }));

    // 确保 forum_user 记录存在再更新计数
    await ensureForumUser(authorName);
    await incrementUserCommentCount(authorName);

    // 🔔 通知触发器（fire-and-forget）
    // 为评论类通知构建评论内容预览（前 60 字）
    const commentPreview = req.content.slice(0, 60);
    const newCommentId = res.id;

    getPostById(req.postId).then(async (post) => {
        if (!post) return;
        const postTitle = post.title;
        // 双语通知字段：帖文标题翻译、评论预览翻译、原文语言标记
        const postTitleEn = post.titleEn;
        const commentPreviewEn = req.contentEn?.slice(0, 60);
        const contentLang = req.contentLang;

        // 收集各通知路径的 target
        const postAuthorTarget = post.authorName !== authorName ? post.authorName : null;
        let parentCommentAuthorTarget: string | null = null;

        if (req.parentId) {
            const result = await getCommentsByPost({ postId: req.postId, page: 1, pageSize: 100 });
            const parentComment = result.comments.find(c => c._id === req.parentId);
            if (parentComment && parentComment.authorName !== authorName) {
                parentCommentAuthorTarget = parentComment.authorName;
            }
        }

        // 管理员集合：用于去重判断（同一管理员 target 只保留最高优先级通知类型）
        const adminUsernames = await getAllAdminUsernames().catch(() => []);
        const adminSet = new Set(adminUsernames);

        // 去重 map: target -> best type（reply_comment > comment_post）
        // 收敛只对管理员 target 生效；非管理员 target 的 comment_post 与 reply_comment 独立共存
        const bestForAdmin = new Map<string, ForumNotification['type']>();
        const notifiedTargets: string[] = [];

        const applyTarget = (target: string | null, type: ForumNotification['type']) => {
            if (!target) return;
            if (adminSet.has(target)) {
                // 管理员 target：收敛到最高优先级类型（reply_comment > comment_post）
                const priority = type === 'reply_comment' ? 3 : type === 'comment_post' ? 2 : 1;
                const existing = bestForAdmin.get(target);
                const existingPriority = existing === 'reply_comment' ? 3 : existing === 'comment_post' ? 2 : 1;
                if (existing === undefined || priority > existingPriority) {
                    bestForAdmin.set(target, type);
                }
            } else {
                // 非管理员 target：独立创建个人通知（可共存）
                createNotification(type, target, authorName, req.postId, postTitle, newCommentId, commentPreview, postTitleEn, commentPreviewEn, contentLang).catch(() => {});
            }
            if (!notifiedTargets.includes(target)) notifiedTargets.push(target);
        };

        // comment_post: 通知帖子作者
        applyTarget(postAuthorTarget, 'comment_post');

        // reply_comment: 通知被回复的评论作者
        applyTarget(parentCommentAuthorTarget, 'reply_comment');

        // 创建管理员 target 的通知（每 target 一条，最高优先级类型）
        for (const [target, type] of bestForAdmin) {
            createNotification(type, target, authorName, req.postId, postTitle, newCommentId, commentPreview).catch(() => {});
        }

        // new_comment: 管理员评论时也通知其他管理员，排除已被个人通知覆盖的管理员
        notifyOtherAdmins('new_comment', authorName, req.postId, postTitle, newCommentId, commentPreview, false, notifiedTargets, postTitleEn, commentPreviewEn, contentLang, adminUsernames);

        // 🔔 订阅通知：通知所有订阅者（排除评论者本人）
        notifySubscribers('post_subscribed_comment', authorName, req.postId, postTitle, newCommentId, commentPreview, postTitleEn, commentPreviewEn, contentLang);
    });

    return { ...comment, _id: res.id };
}

export async function getCommentsByPost(query: CommentListQuery): Promise<CommentListResult> {
    const db = await ensureDB();
    const page = query.page || 1;
    const pageSize = query.pageSize || 50;

    const countRes = await withTimeout(db.collection(COLLECTION_NAMES.forum_comments)
        .where({ postId: query.postId })
        .count());
    const total = countRes.total || 0;

    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_comments)
        .where({ postId: query.postId })
        .orderBy('createdAt', 'desc')
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .get());

    const comments = res.data as ForumComment[];
    return { comments, total, page, pageSize };
}

export async function deleteComment(id: string, postId: string, deleterUsername?: string): Promise<void> {
    const db = await ensureDB();

    // 先获取评论信息，用于后续通知
    let commentAuthorName: string | undefined;
    let preview: string | undefined;
    let previewEn: string | undefined;
    try {
        const commentRes = await withTimeout(db.collection(COLLECTION_NAMES.forum_comments).doc(id).get());
        const raw = commentRes.data;
        const commentData = Array.isArray(raw) ? raw : [raw].filter(Boolean);
        if (commentData.length > 0) {
            const comment = commentData[0] as ForumComment;
            commentAuthorName = comment.authorName;
            if (comment.content) {
                preview = comment.content.replace(/[#*`>\-\[\]()!~]/g, '').slice(0, 60);
            }
            if (comment.contentEn) {
                previewEn = comment.contentEn.replace(/[#*`>\-\[\]()!~]/g, '').slice(0, 60);
            }
        }
    } catch (_e) {
        // best-effort: 获取评论失败不影响删除操作
    }

    await withTimeout(db.collection(COLLECTION_NAMES.forum_comments).doc(id).remove());

    // 原子更新帖子评论数（递减但不低于 0）
    await withTimeout(db.collection(COLLECTION_NAMES.forum_posts)
        .doc(postId)
        .update({ commentCount: db.command.inc(-1) }));

    // 🔔 删除评论时通知评论作者
    if (deleterUsername && commentAuthorName && deleterUsername !== commentAuthorName) {
        try {
            const post = await getPostById(postId);
            createNotification('delete_comment', commentAuthorName, deleterUsername, postId, (post?.title || ''), id, preview, post?.titleEn, previewEn, post?.contentLang).catch(() => {});
        } catch (_e) {
            // best-effort: 通知失败不影响删除操作
        }
    }
}

/* ==================== 点赞 ==================== */

export async function likePost(postId: string, username: string): Promise<{ liked: boolean; likeCount: number }> {
    const db = await ensureDB();

    // 先查后操作：检查是否已点赞，再决定添加或删除
    const existingRes = await withTimeout(db.collection(COLLECTION_NAMES.forum_likes)
        .where({ postId, username })
        .limit(1)
        .get());
    const existing = existingRes.data as ForumLike[];

    if (existing.length > 0) {
        // 已点赞 → 取消点赞
        await withTimeout(db.collection(COLLECTION_NAMES.forum_likes).doc(existing[0]._id!).remove());
        await withTimeout(db.collection(COLLECTION_NAMES.forum_posts)
            .doc(postId)
            .update({ likeCount: db.command.inc(-1) }));
        const post = await getPostById(postId);
        return { liked: false, likeCount: post?.likeCount || 0 };
    } else {
        // 未点赞 → 添加点赞
        const now = Date.now();
        const like: ForumLike = { postId, username, createdAt: now };
        await withTimeout(db.collection(COLLECTION_NAMES.forum_likes).add(like));
        await withTimeout(db.collection(COLLECTION_NAMES.forum_posts)
            .doc(postId)
            .update({ likeCount: db.command.inc(1) }));
        const post = await getPostById(postId);

        // 🔔 like_post: 点赞时通知帖子作者
        if (post && post.authorName !== username) {
            createNotification('like_post', post.authorName, username, postId, post.title, undefined, undefined, post.titleEn, undefined, post.contentLang).catch(() => {});
        }

        return { liked: true, likeCount: post?.likeCount || 0 };
    }
}

export async function hasLiked(postId: string, username: string): Promise<boolean> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_likes)
        .where({ postId, username })
        .limit(1)
        .get());
    return res.data.length > 0;
}

/* ==================== 订阅 ==================== */

export async function subscribeToPost(postId: string, username: string): Promise<void> {
    const db = await ensureDB();
    // 幂等：检查是否已订阅
    const existingRes = await withTimeout(db.collection(COLLECTION_NAMES.forum_subscriptions)
        .where({ postId, username })
        .limit(1)
        .get());
    const existing = existingRes.data as ForumSubscription[];
    if (existing.length > 0) {
        return; // 已订阅，跳过
    }
    const subscription: ForumSubscription = {
        postId,
        username,
        createdAt: Date.now(),
    };
    await withTimeout(db.collection(COLLECTION_NAMES.forum_subscriptions).add(subscription));
}

export async function unsubscribeFromPost(postId: string, username: string): Promise<void> {
    const db = await ensureDB();
    const existingRes = await withTimeout(db.collection(COLLECTION_NAMES.forum_subscriptions)
        .where({ postId, username })
        .limit(1)
        .get());
    const existing = existingRes.data as ForumSubscription[];
    if (existing.length > 0 && existing[0]._id) {
        await withTimeout(db.collection(COLLECTION_NAMES.forum_subscriptions).doc(existing[0]._id).remove());
    }
}

export async function isSubscribed(postId: string, username: string): Promise<boolean> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_subscriptions)
        .where({ postId, username })
        .limit(1)
        .get());
    return res.data.length > 0;
}

export async function getSubscribers(postId: string): Promise<string[]> {
    const db = await ensureDB();
    const res = await withTimeout(db.collection(COLLECTION_NAMES.forum_subscriptions)
        .where({ postId })
        .get());
    const data = res.data as ForumSubscription[];
    return data.map((s) => s.username);
}

/**
 * 通知所有订阅者（fire-and-forget，不 throw）
 */
export function notifySubscribers(
    type: 'post_subscribed_comment' | 'post_subscribed_edit' | 'post_subscribed_delete',
    sourceUsername: string,
    postId: string,
    postTitle: string,
    commentId?: string,
    commentPreview?: string,
    postTitleEn?: string,
    commentPreviewEn?: string,
    contentLang?: 'zh' | 'en',
): void {
    const doNotify = async () => {
        try {
            const subscribers = await getSubscribers(postId);
            for (const subscriber of subscribers) {
                if (subscriber === sourceUsername) continue;
                createNotification(type, subscriber, sourceUsername, postId, postTitle, commentId, commentPreview, postTitleEn, commentPreviewEn, contentLang).catch(() => {});
            }
        } catch (_e) {
            // best-effort: 通知失败不影响主操作
            console.warn('[notifySubscribers] failed:', _e);
        }
    };
    doNotify();
}

/* ==================== 通知 ==================== */

export async function createNotification(
    type: ForumNotification['type'],
    targetUsername: string,
    sourceUsername: string,
    postId: string,
    postTitle: string,
    commentId?: string,
    commentPreview?: string,
    postTitleEn?: string,
    commentPreviewEn?: string,
    contentLang?: 'zh' | 'en',
): Promise<{ id: string } | null> {
    if (sourceUsername === targetUsername) {
        return null; // don't notify self
    }
    try {
        const db = await ensureDB();

        // 确保 forum_notifications 集合存在且可写入
        const collectionReady = await ensureCollection(COLLECTION_NAMES.forum_notifications).catch(() => false);
        if (!collectionReady) {
            console.warn('[notification] forum_notifications collection not writable, skipping notification');
            return null;
        }

        const collection = db.collection(COLLECTION_NAMES.forum_notifications);

        const now = Date.now();
        const notification: ForumNotification = {
            type,
            targetUsername,
            sourceUsername,
            postId,
            postTitle,
            commentId,
            commentPreview,
            // 双语字段：undefined 时不写入
            ...(postTitleEn !== undefined && { postTitleEn }),
            ...(commentPreviewEn !== undefined && { commentPreviewEn }),
            ...(contentLang !== undefined && { contentLang }),
            isRead: false,
            createdAt: now,
        };
        const addResult = await withTimeout(collection.add(notification));
        const addedId = addResult && addResult.id ? String(addResult.id) : '';
        if (!addedId) {
            return null;
        }
        return { id: addedId };
    } catch (e) {
        // best-effort: never block the main operation
        console.warn('[notification] createNotification failed:', e);
        return null;
    }
}

export async function getNotifications(
    username: string,
    page: number = 1,
    pageSize: number = 20,
    unreadOnly: boolean = false,
): Promise<NotificationListResult> {
    try {
        const db = await ensureDB();
        const col = db.collection(COLLECTION_NAMES.forum_notifications);
        const whereClause: Record<string, unknown> = { targetUsername: username };
        if (unreadOnly) {
            whereClause.isRead = false;
        }

        const countRes = await withTimeout(col.where(whereClause).count());
        const total = countRes.total || 0;

        // 按「存活通知序号」定位页面：从第 0 条原始通知开始扫描，保证跨页绝对推进、不重不漏。
        // 每批读取 pageSize 条原始候选，过滤死通知后累计存活条数；达到目标区间才收集。
        // 预算随目标页动态增长（页 N 成本 O(N)，有意换简单性），绝对硬上限防全表扫。
        const targetStart = (page - 1) * pageSize;
        const targetEnd = page * pageSize;
        const scanBudget = Math.min(MAX_PAGE_SCAN_BATCHES, page + 3);
        const collected: ForumNotification[] = [];
        let rawOffset = 0;
        let liveSeen = 0;
        let batches = 0;
        while (liveSeen < targetEnd && batches < scanBudget) {
            const res = await withTimeout(
                col.where(whereClause)
                    .orderBy('createdAt', 'desc')
                    .skip(rawOffset)
                    .limit(pageSize)
                    .get(),
            );
            const batch = (res.data || []) as ForumNotification[];
            batches += 1;
            if (batch.length === 0) break;
            rawOffset += batch.length;
            const liveIds = await lookupLivePostIds(collectPostIds(batch));
            const live = filterNotifications(batch, liveIds);
            for (const notification of live) {
                if (liveSeen >= targetStart && collected.length < pageSize) {
                    collected.push(notification);
                }
                liveSeen += 1;
                if (liveSeen >= targetEnd) break;
            }
            if (batch.length < pageSize) break;
        }

        return { notifications: collected, total, page, pageSize };
    } catch (e) {
        console.warn('[notification] getNotifications failed:', e);
        return { notifications: [], total: 0, page, pageSize };
    }
}

export async function getUnreadCount(username: string): Promise<number> {
    try {
        const db = await ensureDB();
        const col = db.collection(COLLECTION_NAMES.forum_notifications);
        const countRes = await withTimeout(col.where({ targetUsername: username, isRead: false }).count());
        const rawCount = countRes.total || 0;
        if (rawCount === 0) return 0;

        // 按 createdAt desc 有界扫描：最多扫 UNREAD_SCAN_LIMIT 条原始未读。
        // 扫完或确认已覆盖全部候选时返回存活数；触发上限则用 rawCount - 已发现死通知数做保守回退。
        let scanned = 0;
        let liveCount = 0;
        let deadSeen = 0;
        let offset = 0;
        try {
            while (scanned < UNREAD_SCAN_LIMIT) {
                const res = await withTimeout(
                    col.where({ targetUsername: username, isRead: false })
                        .orderBy('createdAt', 'desc')
                        .skip(offset)
                        .limit(UNREAD_SCAN_BATCH)
                        .field({ _id: true, postId: true })
                        .get(),
                );
                const rows = (res.data || []) as ForumNotification[];
                if (rows.length === 0) break;
                offset += rows.length;
                scanned += rows.length;
                const liveIds = await lookupLivePostIds(collectPostIds(rows));
                if (liveIds === null) {
                    // 帖子查询失败：fail-open，回退原始 count（宁可多算）
                    return rawCount;
                }
                const live = filterNotifications(rows, liveIds).length;
                liveCount += live;
                deadSeen += rows.length - live;
                if (rows.length < UNREAD_SCAN_BATCH) break;
            }
        } catch (e) {
            console.warn('[notification] getUnreadCount scan failed, fallback to raw count:', e);
            return rawCount;
        }

        if (scanned >= UNREAD_SCAN_LIMIT && scanned < rawCount) {
            return Math.max(0, rawCount - deadSeen);
        }
        return liveCount;
    } catch (e) {
        // best-effort
        console.warn('[notification] getUnreadCount failed:', e);
        return 0;
    }
}

export async function markAsRead(notificationId: string): Promise<void> {
    const db = await ensureDB();
    await withTimeout(
        db.collection(COLLECTION_NAMES.forum_notifications)
            .doc(notificationId)
            .update({ isRead: true }),
    );
}

/**
 * 打开帖文时，将该帖文（postId）相关的所有未读通知标记为已读。
 * 按 targetUsername + postId + isRead=false 批量更新，复用 forum_notifications 集合，不动数据结构。
 */
export async function markAsReadByPost(username: string, postId: string): Promise<void> {
    try {
        const app = getApp();
        await app.callFunction({
            name: 'gm-forum-notifications',
            data: { action: 'markAsReadByPost', username, postId },
        });
    } catch (e) {
        console.warn('[notification] callFunction "markAsReadByPost" failed, falling back to individual operations:', e);
        // 降级：本地逐条 update（原 batch 逻辑改逐条 doc.update，避免批量写权限问题）
        try {
            const db = await ensureDB();
            const col = db.collection(COLLECTION_NAMES.forum_notifications);
            const res = await withTimeout(
                col.where({ targetUsername: username, postId, isRead: false }).get(),
                BATCH_TIMEOUT,
            );
            const notifications = res.data as ForumNotification[];
            await Promise.all(
                notifications
                    .filter((n) => n._id)
                    .map((n) =>
                        withTimeout(col.doc(n._id!).update({ isRead: true }), BATCH_TIMEOUT).catch(() => {}),
                    ),
            );
        } catch (e2) {
            console.warn('[notification] markAsReadByPost fallback failed:', e2);
        }
    }
}

export async function markAllAsRead(username: string): Promise<void> {
    try {
        const db = await ensureDB();
        // fetch all unread notification ids
        const res = await withTimeout(
            db.collection(COLLECTION_NAMES.forum_notifications)
                .where({ targetUsername: username, isRead: false })
                .get(),
        );
        const notifications = res.data as ForumNotification[];
        const batch = db.createBatch();
        for (const n of notifications) {
            if (n._id) {
                batch.update(db.collection(COLLECTION_NAMES.forum_notifications).doc(n._id), { isRead: true });
            }
        }
        await batch.commit();
    } catch (e) {
        console.warn('[notification] markAllAsRead failed:', e);
    }
}

export async function deleteNotification(notificationId: string): Promise<void> {
    try {
        const db = await ensureDB();
        await withTimeout(
            db.collection(COLLECTION_NAMES.forum_notifications)
                .doc(notificationId)
                .remove(),
        );
    } catch (e) {
        // best-effort: never block the main operation
        console.warn('[notification] deleteNotification failed:', e);
    }
}

/* ==================== Cloud Function Notifications ==================== */

/**
 * 批量通知操作：优先调用云函数，失败时降级为逐条操作
 */
export async function callNotificationCloudFunction(
    action: 'markAllRead' | 'clearAll' | 'markAsReadByPost' | 'deleteByPost',
    username: string,
    postId?: string,
): Promise<unknown> {
    const processLocally = async () => {
        const db = await ensureDB();
        const col = db.collection(COLLECTION_NAMES.forum_notifications);

        if (action === 'markAllRead') {
            // 逐条标记为已读（批量场景使用更长超时）
            const res = await withTimeout(
                col.where({ targetUsername: username, isRead: false }).get(),
                BATCH_TIMEOUT,
            );
            const notifications = res.data as ForumNotification[];
            await Promise.all(
                notifications
                    .filter((n) => n._id)
                    .map((n) =>
                        withTimeout(col.doc(n._id!).update({ isRead: true }), BATCH_TIMEOUT).catch(() => {}),
                    ),
            );
        } else if (action === 'clearAll') {
            // 逐条删除（批量场景使用更长超时）
            const res = await withTimeout(
                col.where({ targetUsername: username }).get(),
                BATCH_TIMEOUT,
            );
            const notifications = res.data as ForumNotification[];
            await Promise.all(
                notifications
                    .filter((n) => n._id)
                    .map((n) =>
                        withTimeout(col.doc(n._id!).remove(), BATCH_TIMEOUT).catch(() => {}),
                    ),
            );
        } else if (action === 'deleteByPost') {
            // 删除帖子后清理其全部通知：按批循环删除直到取空（单批 DELETE_BATCH_SIZE）
            if (!postId) return;
            for (let batch = 0; batch < MAX_DELETE_BATCHES; batch += 1) {
                const res = await withTimeout(
                    col.where({ postId }).field({ _id: true }).limit(DELETE_BATCH_SIZE).get(),
                    BATCH_TIMEOUT,
                );
                const ids = ((res.data || []) as ForumNotification[])
                    .map((n) => n._id)
                    .filter((id): id is string => typeof id === 'string' && id.length > 0);
                if (ids.length === 0) return;
                const results = await Promise.allSettled(
                    ids.map((id) => withTimeout(col.doc(id).remove(), BATCH_TIMEOUT)),
                );
                if (results.every((r) => r.status === 'rejected')) return;
            }
        }
    };

    try {
        const app = getApp();
        // 云函数调用必须带超时：超时按失败处理，走本地兜底/吞掉，绝不挂住 deletePost
        const res = await withTimeout(
            app.callFunction({
                name: 'gm-forum-notifications',
                data: postId ? { action, username, postId } : { action, username },
            }),
            NOTIFY_CLOUD_TIMEOUT,
        );
        return res;
    } catch (e) {
        console.warn(`[notification] callFunction "${action}" failed, falling back to individual operations:`, e);
        try {
            await processLocally();
        } catch (fallbackError) {
            console.warn(`[notification] local fallback "${action}" failed (best-effort):`, fallbackError);
        }
        return undefined;
    }
}

export { uploadImage, createImageMeta, getImagesByPost, getTempImageURL } from './imageService';
export { searchPosts } from './searchService';


