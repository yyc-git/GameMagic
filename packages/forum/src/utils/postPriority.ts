import { isAdmin } from '../constants';
import type { PostPriority } from '../types';

/** 需要优先级权限管控的分区（bug 与 建议同构）。受控分区判定的唯一来源。 */
export const PRIORITY_TAGS = ['bug', '建议'] as const;

/** 是否为受优先级权限管控的分区（bug / 建议） */
export function isPriorityTagName(name: string | undefined): boolean {
    return name !== undefined && (PRIORITY_TAGS as readonly string[]).includes(name);
}

/**
 * 是否展示优先级设置入口。
 * bug 与 建议 分区均仅管理员可设置；其他分区不展示。
 */
export function canSetPriority(tagName: string | undefined, username: string): boolean {
    if (isPriorityTagName(tagName)) return isAdmin(username);
    return false;
}

/**
 * 发帖提交时的最终 priority。
 * 非管理员在 bug / 建议 分区固定为 'low'，忽略界面残留状态。
 */
export function resolveCreatePriority(
    tagName: string | undefined,
    username: string,
    current: PostPriority,
): PostPriority {
    if (isPriorityTagName(tagName) && !isAdmin(username)) return 'low';
    return current;
}

/**
 * 编辑提交时的最终 priority。
 * 非管理员在 bug / 建议 分区不得改动帖子已有值：仅当原帖本身也属于这两个分区时才保留
 * 管理员设置过的原值，否则（如其它分区改成建议）回落 'low'，防止经编辑转换绕过。
 */
export function resolveEditPriority(
    tagName: string | undefined,
    username: string,
    current: PostPriority,
    original: PostPriority,
    originalTagName: string | undefined,
): PostPriority {
    if (isPriorityTagName(tagName) && !isAdmin(username)) {
        return isPriorityTagName(originalTagName) ? original : 'low';
    }
    return current;
}
