/**
 * 论坛通用时间工具
 */
import { t, ForumLanguageKey } from '../i18n/useForumI18n';

/** 将时间戳转换为相对时间字符串（"3 分钟前" 等） */
export function timeAgo(ts: number): string {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return t(ForumLanguageKey.MomentAgo);
    if (mins < 60) return t(ForumLanguageKey.MomentMinute, String(mins));
    const hours = Math.floor(mins / 60);
    if (hours < 24) return t(ForumLanguageKey.MomentHour, String(hours));
    const days = Math.floor(hours / 24);
    if (days < 30) return t(ForumLanguageKey.MomentDay, String(days));
    const months = Math.floor(days / 30);
    if (months < 12) return t(ForumLanguageKey.MomentMonth, String(months));
    return t(ForumLanguageKey.MomentMonth, String(Math.floor(months / 12)));
}
