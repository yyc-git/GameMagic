// AUTO-GENERATED from packages/meta3d-utils/src/text-search/searchCore.ts — do not edit.
// Regenerate: node scripts/sync-search-core.mjs
/**
 * 自然语言搜索打分层（纯函数，无 ctx / db 依赖）。
 *
 * 单一实现源：个人站 / 论坛云函数与其前端本地匹配都用这一份，
 * 保证「分词口径 + 字段权重 + BM25 参数」只有一份。
 *
 * 云函数目录自包含，无法跨包 require，因此部署产物由
 * scripts/sync-search-core.mjs 从本文件生成（自动生成，勿手改）。
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MULTI_TERM_THRESHOLD = exports.MIN_HITS_ABS = exports.MIN_HITS_RATIO = exports.MAX_TERMS = exports.MAX_QUERY_CHARS = exports.BM25_B = exports.BM25_K1 = exports.FIELD_WEIGHTS = void 0;
exports.normalizeText = normalizeText;
exports.tokenizeQuery = tokenizeQuery;
exports.buildDisplayTerms = buildDisplayTerms;
exports.buildSearchIndex = buildSearchIndex;
exports.searchDocuments = searchDocuments;
/** 疑问词/口语前缀：先于分词剥离，避免「怎么/如何/什么」污染 n-gram */
const QUESTION_PHRASES = [
    '我想知道',
    '想知道',
    '为什么',
    '怎么样',
    '怎么',
    '如何',
    '什么',
    '为何',
    '请问',
    '怎样',
    '哪些',
    '哪个',
    '哪里',
    '是否',
    '能不能',
    '可不可以',
    '有没有',
    '多少',
    '帮我',
    '请教',
    '求问'
].sort((a, b) => b.length - a.length);
/** 英文虚词：整词命中才剥离，避免误伤 mcp / react 这类关键词 */
const ASCII_STOPWORDS = new Set([
    'the',
    'a',
    'an',
    'is',
    'are',
    'was',
    'were',
    'to',
    'of',
    'and',
    'or',
    'in',
    'on',
    'at',
    'for',
    'with',
    'how',
    'what',
    'why',
    'which',
    'who',
    'when',
    'where',
    'do',
    'does',
    'did',
    'can',
    'could',
    'i',
    'my',
    'me',
    'we',
    'you',
    'it',
    'this',
    'that'
]);
/** 中文单字虚词：只用于单字 token 过滤，不整词否决合法双字词（如「上下」「这里」） */
const CJK_STOP_CHARS = new Set('的了是在我你他她它们和与或也都就而及等个这那有会要把被对从到为以于之其中上下里吗呢啊吧呀哦嘛让请帮'.split(''));
exports.FIELD_WEIGHTS = { title: 5, tags: 4, summary: 2, content: 1 };
const FIELD_NAMES = Object.keys(exports.FIELD_WEIGHTS);
exports.BM25_K1 = 1.2;
exports.BM25_B = 0.75;
/** 与前端输入框上限对齐：超长查询截断，不报错 */
exports.MAX_QUERY_CHARS = 256;
/** 单次检索最多使用 32 个词项，防止公开云函数被打爆 */
exports.MAX_TERMS = 32;
/** 长查询（≥ MULTI_TERM_THRESHOLD 个词项）的最小命中数门槛 */
exports.MIN_HITS_RATIO = 0.4;
exports.MIN_HITS_ABS = 2;
exports.MULTI_TERM_THRESHOLD = 3;
function requiredHits(termCount) {
    if (termCount < exports.MULTI_TERM_THRESHOLD) {
        return 0;
    }
    return Math.max(exports.MIN_HITS_ABS, Math.ceil(termCount * exports.MIN_HITS_RATIO));
}
function normalizeText(value) {
    return String(value == null ? '' : value)
        .normalize('NFKC')
        .toLowerCase()
        .trim();
}
function joinLocalized(value) {
    if (!value) {
        return '';
    }
    if (typeof value === 'string') {
        return value;
    }
    return [value.zh, value.en].filter(Boolean).join(' ');
}
function fieldTexts(doc) {
    const tags = Array.isArray(doc.tags) ? doc.tags : [];
    return {
        title: normalizeText(joinLocalized(doc.title)),
        summary: normalizeText(joinLocalized(doc.summary)),
        content: normalizeText(joinLocalized(doc.content)),
        tags: normalizeText(tags.map(joinLocalized).join(' '))
    };
}
function stripQuestionPhrases(text) {
    let result = text;
    for (const phrase of QUESTION_PHRASES) {
        if (result.includes(phrase)) {
            result = result.split(phrase).join(' ');
        }
    }
    return result;
}
function splitRuns(text) {
    const segments = text.replace(/[^\p{L}\p{N}]+/gu, ' ').split(/\s+/).filter(Boolean);
    const runs = [];
    segments.forEach((segment) => {
        const matched = segment.match(/[a-z0-9]+|[\u4e00-\u9fff]+/g) || [];
        runs.push(...matched);
    });
    return runs;
}
/**
 * 查询分词：
 * 1. NFKC + 小写 + 去首尾空白，截断到 MAX_QUERY_CHARS
 * 2. 剥离疑问词/口语前缀
 * 3. 标点/空白切段，再按中英文脚本切 run
 * 4. 英文整词保留；中文 run 生成二元组（保证「搜索引擎」能命中「引擎」）
 * 5. 单字虚词丢弃；长度 ≥2 的中文 run 一律产出二元组，不做整词否决
 * 6. 最多保留前 MAX_TERMS 个唯一词项
 */
function tokenizeQuery(query) {
    const text = stripQuestionPhrases(normalizeText(query).slice(0, exports.MAX_QUERY_CHARS));
    if (!text) {
        return [];
    }
    const tokens = [];
    const seen = new Set();
    const push = (token) => {
        if (!token || seen.has(token) || tokens.length >= exports.MAX_TERMS) {
            return;
        }
        seen.add(token);
        tokens.push(token);
    };
    splitRuns(text).forEach((run) => {
        if (/^[a-z0-9]+$/.test(run)) {
            if (!ASCII_STOPWORDS.has(run)) {
                push(run);
            }
            return;
        }
        if (run.length === 1) {
            if (!CJK_STOP_CHARS.has(run)) {
                push(run);
            }
            return;
        }
        for (let index = 0; index < run.length - 1; index += 1) {
            push(run.slice(index, index + 2));
        }
    });
    return tokens;
}
/**
 * 展示用词：剥离疑问词后按标点/空白切出的整段词。
 * 只用于「理解为这些词」回显与前端高亮，不参与检索/打分。
 */
function buildDisplayTerms(query) {
    const text = stripQuestionPhrases(normalizeText(query).slice(0, exports.MAX_QUERY_CHARS));
    if (!text) {
        return [];
    }
    const terms = [];
    const seen = new Set();
    const push = (term) => {
        if (!term || seen.has(term)) {
            return;
        }
        seen.add(term);
        terms.push(term);
    };
    splitRuns(text).forEach((run) => {
        if (/^[a-z0-9]+$/.test(run)) {
            if (!ASCII_STOPWORDS.has(run)) {
                push(run);
            }
            return;
        }
        if (run.length >= 2) {
            push(run);
            return;
        }
        if (!CJK_STOP_CHARS.has(run)) {
            push(run);
        }
    });
    return terms;
}
function buildSearchIndex(docs) {
    const entries = (docs || [])
        .filter((doc) => doc && doc.status === 'published')
        .map((doc) => {
        const texts = fieldTexts(doc);
        return {
            doc,
            texts,
            // 预拼合并字段：idf 只需扫一次 allText，避免每个 term 扫 4 个字段
            allText: FIELD_NAMES.map((field) => texts[field]).join('\n')
        };
    });
    const avgdl = {};
    FIELD_NAMES.forEach((field) => {
        const total = entries.reduce((sum, entry) => sum + entry.texts[field].length, 0);
        avgdl[field] = entries.length ? total / entries.length : 0;
    });
    return { entries, avgdl, size: entries.length };
}
function countOccurrences(haystack, needle) {
    if (!needle) {
        return 0;
    }
    let count = 0;
    let from = 0;
    while (from <= haystack.length) {
        const index = haystack.indexOf(needle, from);
        if (index < 0) {
            break;
        }
        count += 1;
        from = index + needle.length;
    }
    return count;
}
function bm25(tf, dl, avgdl) {
    if (tf <= 0) {
        return 0;
    }
    const norm = avgdl > 0 ? dl / avgdl : 0;
    return (tf * (exports.BM25_K1 + 1)) / (tf + exports.BM25_K1 * (1 - exports.BM25_B + exports.BM25_B * norm));
}
function searchDocuments(index, query, page, pageSize, terms) {
    const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
    const safePageSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : 20;
    const resolvedTerms = (Array.isArray(terms) ? terms : tokenizeQuery(query)).slice(0, exports.MAX_TERMS);
    const displayTerms = buildDisplayTerms(query);
    if (!index || index.size === 0 || resolvedTerms.length === 0) {
        return {
            items: [],
            total: 0,
            page: safePage,
            pageSize: safePageSize,
            hasMore: false,
            terms: resolvedTerms,
            displayTerms,
            filteredOut: 0
        };
    }
    const idf = new Map();
    resolvedTerms.forEach((term) => {
        let df = 0;
        index.entries.forEach((entry) => {
            if (entry.allText.includes(term)) {
                df += 1;
            }
        });
        idf.set(term, Math.log(1 + (index.size - df + 0.5) / (df + 0.5)));
    });
    const scored = [];
    index.entries.forEach((entry) => {
        let score = 0;
        const hitTerms = new Set();
        FIELD_NAMES.forEach((field) => {
            const text = entry.texts[field];
            const dl = text.length;
            resolvedTerms.forEach((term) => {
                const tf = countOccurrences(text, term);
                if (tf > 0) {
                    hitTerms.add(term);
                    score += exports.FIELD_WEIGHTS[field] * idf.get(term) * bm25(tf, dl, index.avgdl[field]);
                }
            });
        });
        if (score > 0) {
            scored.push({ entry, score, hitCount: hitTerms.size });
        }
    });
    scored.sort((a, b) => {
        if (b.score !== a.score) {
            return b.score - a.score;
        }
        const toTime = (value) => {
            if (typeof value === 'number') {
                return Number.isFinite(value) ? value : NaN;
            }
            if (value instanceof Date) {
                return value.getTime();
            }
            if (typeof value === 'string' && value) {
                const parsed = Date.parse(value);
                return Number.isNaN(parsed) ? NaN : parsed;
            }
            return NaN;
        };
        const aTime = toTime(a.entry.doc.publishedAt);
        const bTime = toTime(b.entry.doc.publishedAt);
        if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
            return bTime - aTime;
        }
        const aId = String(a.entry.doc._id || a.entry.doc.slug || '');
        const bId = String(b.entry.doc._id || b.entry.doc.slug || '');
        return bId < aId ? -1 : bId > aId ? 1 : 0;
    });
    const required = requiredHits(resolvedTerms.length);
    const kept = required > 0 ? scored.filter(({ hitCount }) => hitCount >= required) : scored;
    const filteredOut = scored.length - kept.length;
    const total = kept.length;
    const start = (safePage - 1) * safePageSize;
    const items = kept.slice(start, start + safePageSize).map(({ entry, score }) => ({
        ...entry.doc,
        score
    }));
    return {
        items,
        total,
        page: safePage,
        pageSize: safePageSize,
        hasMore: safePage * safePageSize < total,
        terms: resolvedTerms,
        displayTerms,
        filteredOut
    };
}
