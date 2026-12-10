export type ForumLanguage = 'zh' | 'en';

const FORUM_LANG_KEY = 'gm_forum_lang';

export function saveForumLanguage(lang: ForumLanguage): void {
    localStorage.setItem(FORUM_LANG_KEY, lang);
}

export function detectForumLanguage(): ForumLanguage {
    const params = new URLSearchParams(window.location.search);
    const urlLang = params.get('language');
    if (urlLang === 'en') return 'en';
    if (urlLang === 'zh') return 'zh';
    if (!urlLang) {
        const stored = localStorage.getItem(FORUM_LANG_KEY);
        if (stored === 'en' || stored === 'zh') return stored;
    }
    return 'zh';
}
