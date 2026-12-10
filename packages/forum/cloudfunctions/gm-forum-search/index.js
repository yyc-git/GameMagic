/**
 * 论坛搜索云函数。
 *
 * 入口：{ action: 'searchPosts', query, page, pageSize, lang? }
 * 返回：{ items, total, page, pageSize, hasMore, terms, displayTerms, filteredOut }
 *
 * 打分口径来自 search-core.js（由 scripts/sync-search-core.mjs 从
 * packages/meta3d-utils/src/text-search/searchCore.ts 生成，勿手改）。
 *
 * 数据策略：forum_posts 实测 414 条（2026-12-03），<= 2000，采用
 * 分页拉全量 + 进程内缓存（TTL 5min + singleflight）。超过 2000 条时
 * 本函数不能构建全量索引，需改成分页/DB 侧粗筛。
 */
const cloud = require('@cloudbase/node-sdk');
const { buildSearchData, searchRows, fetchAllRows } = require('./searchLogic');

const BASE_COLLECTION = 'gm_forum_posts';
const MAX_INDEXED_DOCS = 2000;
const MAX_PAGE_SIZE = 50;
const INDEX_TTL_MS = 5 * 60 * 1000;

function getCollectionName() {
    const dbEnv = process.env.GM_FORUM_DB_ENV || 'prod';
    return dbEnv === 'local' ? BASE_COLLECTION + '_local' : BASE_COLLECTION;
}

let cache = null;
let cachedAt = 0;
let pending = null;

async function loadCache(db) {
    const now = Date.now();
    if (cache && now - cachedAt < INDEX_TTL_MS) {
        return cache;
    }
    if (pending) {
        return pending;
    }
    pending = (async () => {
        const rows = await fetchAllRows(db, getCollectionName(), MAX_INDEXED_DOCS);
        const next = { ...buildSearchData(rows), builtAt: Date.now() };
        cache = next;
        cachedAt = Date.now();
        return next;
    })();
    try {
        return await pending;
    } finally {
        pending = null;
    }
}

exports.main = async (event) => {
    if (!event || event.action !== 'searchPosts') {
        throw new Error('unsupported action');
    }

    const app = cloud.init({ env: cloud.SYMBOL_CURRENT_ENV });
    const db = app.database();
    const loaded = await loadCache(db);
    const page = Math.max(1, Number(event.page) || 1);
    const pageSize = Math.min(Math.max(1, Number(event.pageSize) || 20), MAX_PAGE_SIZE);

    return searchRows(loaded.index, loaded.rowsById, String(event.query || ''), page, pageSize);
};

module.exports = { main: exports.main, loadCache };
