/**
 * 双语显示工具函数（zh↔en 双向）
 *
 * 包含 Markdown 修复工具，用于恢复翻译过程中被损坏的链接语法。
 */
import type { ForumPost } from '../types';

/**
 * 字段 → 翻译版字段映射表
 */
const EN_FIELD_MAP: Record<string, keyof ForumPost> = {
    title: 'titleEn',
    content: 'contentEn',
    contentPreview: 'contentPreviewEn',
};

/**
 * 根据当前界面语言选择应该显示的字段值（zh↔en 双向）。
 *
 * 规则：
 * 1. 旧数据（无 contentLang）→ 直接显示原文
 * 2. 原文语言和界面语言一致 → 显示原文
 * 3. 语言不一致且有翻译版 → 显示翻译版
 * 4. 没有翻译版 → 回退到原文
 *
/**
 * 修复翻译引入的 Markdown 损坏：
 * - [text]（url）→ [text](url) — 全角括号转半角
 * - [text] (url)   → [text](url) — 修复 ]( 间多余空格
 * - [ text ](url)   → [text](url) — 修剪 [] 内空格
 * - [text]( url )   → [text](url) — 修剪 () 内空格
 * - ? param=       → ?param=      — 修复 URL query string 空格
 * - domain.xxx/..  → https://... — 补回协议前缀
 * - ! [alt]        → ![alt]      — 修复图片语法
 */
export function repairTranslatedMarkdown(text: string): string {
    // ===== 全角修复 =====
    text = text.replace(/\[([^\]]*)\]（([^）]*)）/g, '[$1]($2)');
    text = text.replace(/!\[([^\]]*)\]（([^）]*)）/g, '![$1]($2)');
    text = text.replace(/(https?)：\/\//g, '$1://');

    // ===== 空格修复 =====
    text = text.replace(/\[\s*([^\]]*?)\s*\]\s*\(([^)]+)\)/g, '[$1]($2)');
    text = text.replace(/\[\s*([^\]]*?)\s*\]\s*（([^）]+)）/g, '[$1]($2)');
    text = text.replace(/\[([^\]]*)\]\s*\(\s*([^)]*?)\s*\)/g, '[$1]($2)');
    text = text.replace(/\[([^\]]*)\]\s*（\s*([^）]*?)\s*）/g, '[$1]($2)');
    text = text.replace(/!\[\s*([^\]]*?)\s*\]\s*\(([^)]+)\)/g, '![$1]($2)');
    text = text.replace(/!\[([^\]]*)\]\s*\(\s*([^)]*?)\s*\)/g, '![$1]($2)');
    text = text.replace(/!\s+\[/g, '![');

    // ===== URL query string 内空格 =====
    text = text.replace(/(\?\s+)([a-zA-Z0-9_]+=)/g, '?$2');
    text = text.replace(/(&\s+)([a-zA-Z0-9_]+=)/g, '&$2');

    // ===== 补回 https:// =====
    text = text.replace(
        /\[([^\]]*)\]\(([a-zA-Z0-9][-a-zA-Z0-9]*(\.[a-zA-Z][-a-zA-Z0-9]*)*\.[a-zA-Z]{2,}(?:\/[^)]*)?)\)/g,
        (_match, linkText, url) => {
            if (/^(?:https?:\/\/|mailto:|tel:|ftp:|#|\/)/.test(url)) return _match;
            return '[' + linkText + '](https://' + url + ')';
        }
    );
    return text;
}

/**
 * 双语选择核心逻辑（供 selectLocalized / selectLocalizedText 共用）：
 * 1. contentLang 为 undefined（存量数据）→ 显示原文
 * 2. contentLang === currentLang → 显示原文
 * 3. contentLang !== currentLang 且有翻译版 → 显示翻译版
 * 4. 无翻译版 → 回退原文
 */
export function selectLocalizedCore(
    original: string,
    translation: string | undefined,
    contentLang: 'zh' | 'en' | undefined,
    currentLang: 'zh' | 'en',
): string {
    // 旧数据（无语言标记）→ 直接显示原文
    if (contentLang === undefined) return original;

    // 原文语言和界面语言一致 → 显示原文
    if (contentLang === currentLang) return original;

    // 语言不一致 → 尝试显示翻译版
    if (translation) return translation;

    // 没有翻译版 → 回退到原文
    return original;
}

/**
 * @param post 帖子/评论对象
 * @param currentLang 当前界面语言
 * @param field 字段名：'title' | 'content' | 'contentPreview'
 */
export function selectLocalized(
    post: Partial<ForumPost>,
    currentLang: 'zh' | 'en',
    field: 'title' | 'content' | 'contentPreview'
): string {
    const value = post[field];
    if (typeof value !== 'string') return '';

    const translatedField = EN_FIELD_MAP[field];
    const translated = post[translatedField] as string | undefined;

    return selectLocalizedCore(value, translated, post.contentLang, currentLang);
}
