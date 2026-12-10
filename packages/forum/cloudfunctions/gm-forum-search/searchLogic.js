/**
 * 论坛行数据 ↔ 检索索引 的适配层（纯函数，无云环境依赖）。
 * searchRows 是生产 index.js 与测试共用的唯一检索入口；
 * fetchAllRows 负责分页拉全量（绕开单次 limit 上限）；
 * toSearchDoc 把扁平的论坛行字段映射为双语 SearchDoc。
 */
const searchCore = require('./search-core');

const PREVIEW_CHARS = 120;
const MAX_PAGE_SIZE = 50;
const FETCH_PAGE_SIZE = 500;

function preview(text) {
    return String(text == null ? '' : text)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, PREVIEW_CHARS);
}

function toTimestamp(value) {
    if (value == null || value === '') {
        return 0;
    }
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : 0;
    }
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
}

function toSearchDoc(row) {
    return {
        _id: row._id,
        status: 'published',
        title: { zh: row.title || '', en: row.titleEn || '' },
        summary: { zh: preview(row.content), en: preview(row.contentEn) },
        content: { zh: row.content || '', en: row.contentEn || '' },
        tags: [row.tagName, row.tagNameEn].filter(Boolean),
        publishedAt: toTimestamp(row.createdAt || row.lastReplyAt || 0)
    };
}

function toListItem(row) {
    return {
        _id: row._id,
        title: row.title || '',
        titleEn: row.titleEn || '',
        contentPreview: preview(row.content),
        contentPreviewEn: preview(row.contentEn),
        contentLang: row.contentLang,
        contentType: row.contentType,
        authorId: row.authorId,
        authorName: row.authorName,
        tagId: row.tagId,
        tagName: row.tagName,
        isPinned: !!row.isPinned,
        isEssence: !!row.isEssence,
        createdAt: row.createdAt,
        lastReplyAt: row.lastReplyAt,
        commentCount: row.commentCount || 0,
        viewCount: row.viewCount || 0,
        likeCount: row.likeCount || 0
    };
}

function clampPage(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

function clampPageSize(value) {
    const parsed = Number(value);
    const safe = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 20;
    return Math.min(Math.max(1, safe), MAX_PAGE_SIZE);
}

function buildIndex(rows) {
    return searchCore.buildSearchIndex((rows || []).map(toSearchDoc));
}

function buildSearchData(rows) {
    const sourceRows = rows || [];
    return {
        index: buildIndex(sourceRows),
        rowsById: new Map(sourceRows.map((row) => [row._id, row]))
    };
}

function searchRows(index, rowsById, query, page, pageSize) {
    const result = searchCore.searchDocuments(
        index,
        query,
        clampPage(page),
        clampPageSize(pageSize)
    );
    return {
        items: result.items.map((entry) => toListItem(rowsById.get(entry._id))),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        hasMore: result.hasMore,
        terms: result.terms,
        displayTerms: result.displayTerms,
        filteredOut: result.filteredOut
    };
}

async function fetchAllRows(db, collection, maxDocs, pageSize) {
    const size = pageSize || FETCH_PAGE_SIZE;
    const countRes = await db.collection(collection).count();
    const total = Number(countRes && countRes.total) || 0;
    if (total > maxDocs) {
        throw new Error(
            `${collection} has ${total} docs, exceeds in-memory search limit ${maxDocs}`
        );
    }
    const rows = [];
    let skip = 0;
    while (true) {
        const res = await db.collection(collection).skip(skip).limit(size).get();
        const batch = (res && res.data) || [];
        if (batch.length === 0) {
            break;
        }
        rows.push(...batch);
        skip += batch.length;
        if (rows.length >= total || batch.length < size) {
            break;
        }
    }
    return rows;
}

module.exports = {
    toSearchDoc,
    toListItem,
    buildIndex,
    buildSearchData,
    searchRows,
    fetchAllRows,
    clampPage,
    clampPageSize
};
