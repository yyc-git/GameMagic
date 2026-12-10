/**
 * 用户名显示工具 — 支持论坛用户名中英文翻译显示
 *
 * 提供缓存机制减少对 CloudBase 的查询。
 */
import { getForumUser } from '../api/forumService';
import { getAdminDisplayName } from '../constants';

/** 缓存最大条目数 */
const CACHE_MAX_SIZE = 100;

/** 用户名翻译缓存 Map<username, Record<lang, translatedName>> */
export const translatedNameCache = new Map<string, Record<string, string>>();

/** 进行中的请求去重 Map<username, Promise<string>> */
const pendingRequests = new Map<string, Promise<string>>();

/** Cache FIFO 顺序队列 */
const cacheOrder: string[] = [];

function ensureCacheCapacity(): void {
    while (cacheOrder.length >= CACHE_MAX_SIZE) {
        const oldest = cacheOrder.shift();
        if (oldest !== undefined) {
            translatedNameCache.delete(oldest);
        }
    }
}

function cacheSet(username: string, value: Record<string, string>): void {
    ensureCacheCapacity();
    if (!translatedNameCache.has(username)) {
        cacheOrder.push(username);
    }
    translatedNameCache.set(username, value);
}

/**
 * 获取翻译后的用户名
 *
 * 查找顺序：
 * 1. 管理员用户名 → 从 ADMIN_DISPLAY_NAMES 双语映射表获取（通过 constants.getAdminDisplayName）
 * 2. 缓存命中 → 直接返回
 * 3. 缓存未命中 → 调用 getForumUser API → 缓存结果（含负缓存）
 * 4. 无翻译版本 → 回退到原始 username
 *
 * @param username 原始用户名
 * @param lang 目标语言 'zh' | 'en'
 * @returns 翻译后的用户名，翻译不存在时返回原始用户名
 */
export async function getTranslatedUsername(
    username: string,
    lang: 'zh' | 'en',
): Promise<string> {
    // 1. 检查是否是管理员（管理员有预设双语名称）
    const adminName = getAdminDisplayName(username, lang);
    if (adminName !== username) {
        return adminName;
    }

    // 2. 检查缓存
    const cached = translatedNameCache.get(username);
    if (cached !== undefined) {
        // 负缓存（空对象）或正向缓存
        return cached[lang] || cached['zh'] || username;
    }

    // 3. 并发请求去重：同一 username 的进行中请求复用
    const pending = pendingRequests.get(username);
    if (pending) {
        return pending;
    }

    // 4. 从数据库获取
    const promise = (async (): Promise<string> => {
        try {
            const user = await getForumUser(username);
            if (user?.translatedName) {
                cacheSet(username, user.translatedName);
                return user.translatedName[lang] || user.translatedName['zh'] || username;
            }
            // 负缓存：用户无翻译版本，避免重复查询
            cacheSet(username, {});
            return username;
        } catch (err) {
            console.warn('[getTranslatedUsername] failed to fetch forum user:', err);
            return username;
        } finally {
            pendingRequests.delete(username);
        }
    })();

    pendingRequests.set(username, promise);
    return promise;
}
