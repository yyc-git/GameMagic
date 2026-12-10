/**
 * 翻译服务 — 封装 CloudBase 云函数调用 + 语言检测
 *
 * 支持 zh↔en 双向翻译。
 * contentPreviewEn 字段不在本服务生成，由 forumService 统一处理（参见 forumService.createPost/updatePost）。
 */
import { getApp } from './cloudbase';

/**
 * GameMagic 本轮不接翻译云函数（D3/D14）：短路返回原文，避免每次发帖/编辑都发死请求。
 * 后续接入时改回 true 并部署 gm-forum-translate。
 */
export const TRANSLATE_ENABLED = false;

const ZH_REGEX = /[\u4e00-\u9fff]/;
// 超时必须 > 云函数最坏耗时（单字段 4+2.3+4=10.3s，双字段 20.6s），
// 否则客户端先超时、callFunction 无法取消，会留下孤儿请求并制造并发 429。
/** 单字段翻译超时（毫秒） */
const TRANSLATE_TIMEOUT = 14000;
/** 多字段（title+content）一次云函数调用的超时（毫秒） */
const TRANSLATE_FIELDS_TIMEOUT = 26000;
/** 单次翻译载荷保护（语义层的超长判定由云函数按 token 预算负责） */
const MAX_PAYLOAD_CHARS = 12000;

export type TranslationFailureKind =
    | 'config'
    | 'auth'
    | 'quota'
    | 'permission'
    | 'bad_request'
    | 'too_long'
    | 'rate_limit'
    | 'transient'
    | 'upstream'
    | 'integrity';

export interface TranslationFailure {
    kind: TranslationFailureKind;
    code: string;
    message: string;
    retryable: boolean;
    retryAfterMs?: number;
    field?: 'title' | 'content';
}

export class TranslationError extends Error {
    failure: TranslationFailure;

    constructor(failure: TranslationFailure) {
        super(failure.message);
        this.name = 'TranslationError';
        this.failure = failure;
    }
}

/**
 * 超时包装
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return Promise.race([
        promise,
        new Promise<T>((_, reject) =>
            setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms)
        ),
    ]);
}

/**
 * 检测文本中是否包含中文字符。
 * 纯同步，不依赖任何异步服务。
 */
export function detectLanguage(text: string): 'zh' | 'en' {
    return ZH_REGEX.test(text) ? 'zh' : 'en';
}

/**
 * 翻译后的 Markdown 链接修复：
 * 腾讯机器翻译将 Markdown 标记当普通文本翻译，可能插入空格破坏语法，
 * 例如 [text] (url) → [text](url)、![alt] (url) → ![alt](url)。
 * 此函数修复常见的翻译导致的 Markdown 损坏。
 */
function repairTranslatedMarkdown(text: string): string {
    // ===== 全角修复（TMT 可能把 () 转为 （）等） =====
    // [text]（url）→ [text](url)
    text = text.replace(/\[([^\]]*)\]（([^）]*)）/g, '[$1]($2)');
    // 图片：![alt]（url）→ ![alt](url)
    text = text.replace(/!\[([^\]]*)\]（([^）]*)）/g, '![$1]($2)');
    // https：// → https://
    text = text.replace(/(https?)：\/\//g, '$1://');

    // ===== 空格修复 =====
    // 修剪 [text] 两端
    text = text.replace(/\[\s*([^\]]*?)\s*\]\s*\(([^)]+)\)/g, '[$1]($2)');
    text = text.replace(/\[\s*([^\]]*?)\s*\]\s*（([^）]+)）/g, '[$1]($2)');
    // 修剪 (url) 两端
    text = text.replace(/\[([^\]]*)\]\s*\(\s*([^)]*?)\s*\)/g, '[$1]($2)');
    text = text.replace(/\[([^\]]*)\]\s*（\s*([^）]*?)\s*）/g, '[$1]($2)');
    // 图片
    text = text.replace(/!\[\s*([^\]]*?)\s*\]\s*\(([^)]+)\)/g, '![$1]($2)');
    text = text.replace(/!\[([^\]]*)\]\s*\(\s*([^)]*?)\s*\)/g, '![$1]($2)');
    text = text.replace(/!\s+\[/g, '![');

    // ===== Heading space fix =====
    // 翻译后 `#Title` 缺少空格，导致渲染为普通文本而非 heading
    text = text.replace(/^(#{1,6})([^#\s])/gm, '$1 $2');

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
 * 调用 CloudBase 翻译云函数
 */
export async function translateText(
    text: string,
    source: 'zh' | 'en',
    target: 'zh' | 'en'
): Promise<string | undefined> {
    if (source === target) return text;
    if (!text.trim()) return text;
    if (!TRANSLATE_ENABLED) return text;

    try {
        const app = getApp();
        const res = await withTimeout(app.callFunction({
            // gm-forum-translate 云函数本轮未移植；TRANSLATE_ENABLED=false 已短路，仅保留正确函数名。
            name: 'gm-forum-translate',
            data: { text, source, target },
        }), TRANSLATE_TIMEOUT) as { result?: {
            translatedText?: string;
            skipped?: string;
            error?: string;
            kind?: string;
            code?: string;
            retryable?: boolean;
            retryAfterMs?: number;
        } };
        const result = res?.result;
        if (result && typeof result.translatedText === 'string') {
            if (result.skipped === 'no_text') {
                return undefined;
            }
            // 修复翻译引入的 Markdown 链接损坏
            return repairTranslatedMarkdown(result.translatedText);
        }
        if (result && typeof result.error === 'string') {
            throw new TranslationError({
                kind: (result.kind as TranslationFailureKind) || 'upstream',
                code: result.code || 'UNKNOWN',
                message: result.error,
                retryable: !!result.retryable,
                retryAfterMs: result.retryAfterMs,
            });
        }
        throw new TranslationError({
            kind: 'upstream',
            code: 'MALFORMED_RESULT',
            message: 'Unexpected translate response: ' + JSON.stringify(result),
            retryable: false,
        });
    } catch (err) {
        console.warn('[translateText] failed:', err);
        throw err;
    }
}

export function getTranslationWarningText(failure?: TranslationFailure): string | undefined {
    if (!failure) return undefined;
    if (failure.kind === 'too_long') return '内容过长，未生成译文';
    if (failure.kind === 'integrity') return '翻译失败，已以原文发布';
    if (failure.kind === 'config') return '翻译服务未配置，已按单语发布';
    return '翻译服务暂不可用，已按单语发布';
}

function toTranslationFailure(err: unknown): TranslationFailure {
    if (err instanceof TranslationError) {
        return err.failure;
    }
    return {
        kind: 'upstream',
        code: 'UNKNOWN',
        message: err instanceof Error ? err.message : String(err),
        retryable: false,
    };
}

function payloadTooLargeFailure(field: 'title' | 'content'): TranslationFailure {
    return {
        kind: 'too_long',
        code: 'PAYLOAD_TOO_LARGE',
        message: field + ' exceeds ' + MAX_PAYLOAD_CHARS + ' chars',
        retryable: false,
        field,
    };
}

interface FieldsCallResponse {
    error?: string;
    code?: string;
    kind?: string;
    retryable?: boolean;
    retryAfterMs?: number;
    fields?: {
        title?: { translatedText?: string };
        content?: { translatedText?: string };
    };
    failures?: Array<{
        field?: string;
        kind?: string;
        code?: string;
        error?: string;
        message?: string;
        retryable?: boolean;
        retryAfterMs?: number;
    }>;
}

/**
 * 将标题和内容翻译为另一种语言（zh↔en 双向）。
 *
 * 注意：
 * - 双向翻译：中文→英文 或 英文→中文
 * - 翻译结果统一存放在 titleEn/contentEn 字段
 * - 不生成 contentPreviewEn 字段（由 forumService 统一生成）
 * - 翻译失败时返回的字段为 undefined，不阻塞发帖/编辑流程
 *
 * @param title   待翻译标题
 * @param content 待翻译内容
 * @param source  源语言（由 detectLanguage 事先判定）
 */
export async function translatePostFields(
    title: string,
    content: string,
    source: 'zh' | 'en'
): Promise<{
    titleEn: string | undefined;
    contentEn: string | undefined;
    failures: TranslationFailure[];
}> {
    // 双向翻译：源语言是中文则译为英文，源语言是英文则译为中文
    const target = source === 'zh' ? 'en' : 'zh';

    if (!TRANSLATE_ENABLED) {
        return { titleEn: undefined, contentEn: undefined, failures: [] };
    }

    const failures: TranslationFailure[] = [];
    let titleEn: string | undefined;
    let contentEn: string | undefined;

    const titlePresent = typeof title === 'string' && title.trim().length > 0;
    const contentPresent = typeof content === 'string' && content.trim().length > 0;

    if (!titlePresent && !contentPresent) {
        return { titleEn, contentEn, failures };
    }

    const titleTooLarge = titlePresent && title.length > MAX_PAYLOAD_CHARS;
    const contentTooLarge = contentPresent && content.length > MAX_PAYLOAD_CHARS;

    // 只有单字段可译（另一个为空/超长）→ 走 8s 的单字段路径，避免无谓的多字段调用。
    if (!titlePresent || !contentPresent || titleTooLarge || contentTooLarge) {
        if (titlePresent) {
            if (titleTooLarge) {
                failures.push(payloadTooLargeFailure('title'));
            } else {
                try {
                    titleEn = await translateText(title, source, target);
                } catch (err) {
                    failures.push(Object.assign(toTranslationFailure(err), { field: 'title' as const }));
                }
            }
        }
        if (contentPresent) {
            if (contentTooLarge) {
                failures.push(payloadTooLargeFailure('content'));
            } else {
                try {
                    contentEn = await translateText(content, source, target);
                } catch (err) {
                    failures.push(Object.assign(toTranslationFailure(err), { field: 'content' as const }));
                }
            }
        }
        return { titleEn, contentEn, failures };
    }

    // 多字段一次调用：云函数内部严格串行，最坏 2 × 10.3s < 30s SCF 超时。
    try {
        const app = getApp();
        const res = await withTimeout(app.callFunction({
            // gm-forum-translate 云函数本轮未移植；TRANSLATE_ENABLED=false 已短路，仅保留正确函数名。
            name: 'gm-forum-translate',
            data: { fields: { title, content }, source, target },
        }), TRANSLATE_FIELDS_TIMEOUT) as { result?: FieldsCallResponse };

        const result = res?.result;
        if (!result || typeof result !== 'object') {
            failures.push({
                kind: 'upstream',
                code: 'MALFORMED_RESULT',
                message: 'Unexpected translate response: ' + JSON.stringify(result),
                retryable: false,
            });
            return { titleEn, contentEn, failures };
        }

        // 顶层错误（INVALID_LANG / EMPTY_FIELDS 等）不能静默吞掉
        if (typeof result.error === 'string') {
            failures.push({
                kind: (result.kind as TranslationFailureKind) || 'upstream',
                code: result.code || 'UNKNOWN',
                message: result.error,
                retryable: !!result.retryable,
                retryAfterMs: result.retryAfterMs,
            });
            return { titleEn, contentEn, failures };
        }

        if (result.fields && typeof result.fields === 'object') {
            const titleResult = result.fields.title;
            const contentResult = result.fields.content;
            if (titleResult && typeof titleResult.translatedText === 'string' && titleResult.translatedText.trim().length > 0) {
                titleEn = repairTranslatedMarkdown(titleResult.translatedText);
            }
            if (contentResult && typeof contentResult.translatedText === 'string' && contentResult.translatedText.trim().length > 0) {
                contentEn = repairTranslatedMarkdown(contentResult.translatedText);
            }
        }

        if (Array.isArray(result.failures)) {
            for (const item of result.failures) {
                failures.push({
                    kind: (item.kind as TranslationFailureKind) || 'upstream',
                    code: item.code || 'UNKNOWN',
                    message: item.error || item.message || '',
                    retryable: !!item.retryable,
                    retryAfterMs: item.retryAfterMs,
                    field: item.field === 'title' ? 'title' : 'content',
                });
            }
        }
    } catch (err) {
        failures.push(toTranslationFailure(err));
    }

    return {
        titleEn,
        contentEn,
        failures,
    };
}

/**
 * 自动翻译结果类型
 */
export interface AutoTranslateResult {
    titleEn?: string;
    contentEn?: string;
    contentLang: 'zh' | 'en';
    /** 首个翻译失败信息；无失败时为 undefined。用于提交后提示，不阻塞发帖。 */
    translationError?: TranslationFailure;
}

/**
 * 一站式翻译入口：检测语言 → 翻译（zh↔en 双向）→ 返回语言标记 + 翻译结果。
 *
 * 翻译失败时不阻塞发帖，仅返回语言检测结果（contentLang）。
 * detectLanguage 是纯同步操作，不依赖翻译服务可用性。
 * 对于英文原文，contentEn 储存的是中文翻译结果。
 *
 * @param title   标题
 * @param content 内容（需已按页面要求规范化处理）
 */
export async function autoTranslate(
    title: string,
    content: string
): Promise<AutoTranslateResult> {
    const lang = detectLanguage(title + content);
    const translation = await translatePostFields(title, content, lang).catch(() => undefined);
    return {
        titleEn: translation?.titleEn,
        contentEn: translation?.contentEn,
        contentLang: lang,
        translationError: translation?.failures?.[0],
    };
}
