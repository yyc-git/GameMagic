/**
 * 优先级显示工具函数
 *
 * 集中管理优先级的颜色和文本展示逻辑，消除 PostCard / PostDetailPage 中的重复三元链。
 */
import type { PostPriority } from '../types';
import { t, ForumLanguageKey } from '../i18n/useForumI18n';

/**
 * 根据优先级返回对应的 Ant Design Tag 颜色
 */
export function getPriorityColor(priority: PostPriority): string {
    return priority === 'high' ? 'red' : priority === 'medium' ? 'blue' : 'default';
}

/**
 * 根据优先级返回已国际化的标签文本
 */
export function getPriorityLabel(priority: PostPriority): string {
    return priority === 'high'
        ? t(ForumLanguageKey.PriorityHigh)
        : priority === 'medium'
            ? t(ForumLanguageKey.PriorityMedium)
            : t(ForumLanguageKey.PriorityLow);
}
