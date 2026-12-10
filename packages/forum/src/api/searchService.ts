/**
 * 论坛搜索服务层 — 走 gm-forum-search 云函数（服务端 BM25 打分）。
 *
 * 口径与个人站一致：疑问词剥离 + 中文二元组 + 字段权重 + 长查询命中门槛。
 * 云函数返回的 total 是真实命中数，不是本页合并数。
 */
import { ensureDB, getApp } from './cloudbase';
import type { PostListResult, ForumPost } from '../types';
import { withTimeout } from './forumService';

const SEARCH_TIMEOUT = 15000;

export interface ForumSearchResult extends PostListResult {
    hasMore: boolean;
    terms: string[];
    displayTerms: string[];
    filteredOut: number;
}

interface SearchCloudResponse {
    items?: ForumPost[];
    total?: number;
    page?: number;
    pageSize?: number;
    hasMore?: boolean;
    terms?: string[];
    displayTerms?: string[];
    filteredOut?: number;
}

export async function searchPosts(keyword: string, page: number = 1, pageSize: number = 20): Promise<ForumSearchResult> {
    await ensureDB();
    const app = getApp();
    const res = await withTimeout(app.callFunction({
        name: 'gm-forum-search',
        data: { action: 'searchPosts', query: keyword, page, pageSize },
    }), SEARCH_TIMEOUT) as { result?: SearchCloudResponse };

    if (!res || !res.result) {
        throw new Error('gm-forum-search returned empty result');
    }
    const result = res.result;
    const posts = Array.isArray(result.items) ? result.items : [];
    return {
        posts,
        total: Number(result.total) || 0,
        page: Number(result.page) || page,
        pageSize: Number(result.pageSize) || pageSize,
        hasMore: !!result.hasMore,
        terms: Array.isArray(result.terms) ? result.terms : [],
        displayTerms: Array.isArray(result.displayTerms) ? result.displayTerms : [],
        filteredOut: Number(result.filteredOut) || 0,
    };
}
