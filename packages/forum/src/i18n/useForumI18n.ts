/**
 * useForumI18n – module-level singleton pattern.
 *
 * This module uses a single mutable module scope (`currentLang`, `textData`, `listeners`)
 * so that all consumers share the same language state and text translations without
 * requiring a provider or context. Language can only be changed via {@link setLanguage},
 * and the current value is read through the {@link getCurrentLang} getter to prevent
 * direct mutation from outside the module.
 *
 * Testing / SSR note: the singleton state is process-wide. In unit tests or SSR
 * environments, import and call {@link setLanguage} before rendering to set the
 * expected language. Consider clearing/resetting via a dedicated `resetForTest()`
 * export if cross-test isolation is needed.
 */

import { useState, useEffect } from 'react';
import { ForumLanguageKey } from './enums';
import { ForumI18nData, getForumTextData } from './index';
import { ForumLanguage, detectForumLanguage } from './language';

let currentLang: ForumLanguage = 'zh';
let textData: ForumI18nData = {};
const listeners: Set<() => void> = new Set();

function updateTextData() {
    textData = getForumTextData()[currentLang] || {};
    listeners.forEach(fn => fn());
}

export function getCurrentLang(): ForumLanguage {
    return currentLang;
}

export function t(key: ForumLanguageKey, ...args: string[]): string {
    let text = textData[key];
    if (text === undefined) text = '';
    if (args.length > 0) {
        args.forEach((arg, i) => { text = text.replace(`{${i}}`, arg); });
    }
    return text;
}

export function setLanguage(lang: ForumLanguage) {
    currentLang = lang;
    updateTextData();
}

export function useForumI18n() {
    const [, setTick] = useState(0);
    useEffect(() => {
        if (Object.keys(textData).length === 0) {
            const lang = detectForumLanguage();
            setLanguage(lang);
        }
        const listener = () => setTick(t => t + 1);
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    }, []);
    return { t, currentLang: getCurrentLang() };
}

// Re-export for convenience
export { ForumLanguageKey };
export type { ForumLanguage };
