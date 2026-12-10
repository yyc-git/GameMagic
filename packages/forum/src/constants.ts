/**
 * 自动巡检帖作者 ID（机器标识）。
 * 与 cloudfunctions/game-error-patrol/postBuilder.js 写入的 authorId 同值；
 * 仅用于「全部」首页列表排除，业务代码禁写字符串字面量。
 */
export const AUTO_PATROL_AUTHOR_ID = 'system:game-error-patrol';

/** 唯一管理员账号名（业务真值集中在此） */
export const ADMIN_USERNAME = 'admin';

/** 版主用户名列表 */
export const MODERATOR_USERNAMES: string[] = [ADMIN_USERNAME];

/** 检查是否为管理员 */
export function isAdmin(username: string): boolean {
    return MODERATOR_USERNAMES.includes(username);
}

/** 管理员用户名的双语映射表 */
export const ADMIN_DISPLAY_NAMES: Record<string, Record<string, string>> = {
    [ADMIN_USERNAME]: { zh: '开发团队', en: 'Dev Team' },
};

/** 根据用户名和语言获取对外显示名称 */
export function getAdminDisplayName(username: string, lang: 'zh' | 'en' = 'zh'): string {
    const names = ADMIN_DISPLAY_NAMES[username];
    if (names) return names[lang] || names['zh'] || username;
    return username;
}

/** 根据用户名获取对外显示图标 */
export function getAdminIcon(username: string): string {
    if (username === ADMIN_USERNAME) return '👑';
    return '';
}
