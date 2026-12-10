/**
 * 通知读取侧的帖子存在性过滤。
 * 口径：postId 缺失/空串 = 非帖级通知，永不过滤；帖子查询失败 = 未知，fail-open 原样返回。
 */
import { ensureDB } from './cloudbase';
import { COLLECTION_NAMES } from '../types';
import type { ForumNotification } from '../types';

const POST_LOOKUP_CHUNK = 100;
const POST_LOOKUP_TIMEOUT = 10000;

// 共享超时实现：成功/失败后清理 timer，避免残留句柄（jest open-handle / 云函数延迟 freeze）
export function withTimeout(promise: Promise<any>, ms: number = 10000): Promise<any> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<any>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Operation timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
    });
}

export function collectPostIds(notifications: Array<Pick<ForumNotification, 'postId'>>): string[] {
    const ids = new Set<string>();
    notifications.forEach((item) => {
        if (item && typeof item.postId === 'string' && item.postId.length > 0) {
            ids.add(item.postId);
        }
    });
    return Array.from(ids);
}

export async function lookupLivePostIds(postIds: string[]): Promise<Set<string> | null> {
    if (postIds.length === 0) return new Set();
    const live = new Set<string>();
    try {
        const db = await ensureDB();
        const command: { in: (values: string[]) => unknown } = db.command;
        for (let start = 0; start < postIds.length; start += POST_LOOKUP_CHUNK) {
            const chunk = postIds.slice(start, start + POST_LOOKUP_CHUNK);
            const res = await withTimeout(
                db.collection(COLLECTION_NAMES.forum_posts)
                    .where({ _id: command.in(chunk) })
                    .field({ _id: true })
                    .limit(chunk.length)
                    .get(),
                POST_LOOKUP_TIMEOUT,
            );
            ((res.data || []) as Array<{ _id: string }>).forEach((row) => {
                if (row && row._id) live.add(row._id);
            });
        }
        return live;
    } catch (error) {
        console.warn('[notification] lookupLivePostIds failed, fail-open:', error);
        return null;
    }
}

export function filterNotifications<T extends Pick<ForumNotification, 'postId'>>(
    notifications: T[],
    livePostIds: Set<string> | null,
): T[] {
    if (livePostIds === null) return notifications;
    return notifications.filter((item) => {
        if (!item || typeof item.postId !== 'string' || item.postId.length === 0) return true;
        return livePostIds.has(item.postId);
    });
}
