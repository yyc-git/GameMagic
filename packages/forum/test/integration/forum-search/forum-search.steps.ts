import { COLLECTION_NAMES as COL } from '../../../src/types';
// bug-files: packages/meta3d-utils/src/text-search/searchCore.ts, packages/forum/cloudfunctions/gm-forum-search/searchLogic.js, packages/forum/cloudfunctions/gm-forum-search/index.js
// test-change: 删除只测 searchRows 的「第二次不重建索引」tautology，改为经 index.js 的 loadCache 断言缓存/singleflight/TTL；新增 publishedAt 混合类型 tie-break 与云函数空 result 用例
import { defineFeature, loadFeature } from 'jest-cucumber';
import path from 'path';
import {
    buildSearchIndex,
    searchDocuments,
    tokenizeQuery,
} from '../../../cloudfunctions/gm-forum-search/search-core.js';
import { buildSearchData, fetchAllRows, searchRows } from '../../../cloudfunctions/gm-forum-search/searchLogic.js';
import { getApp } from '../../../src/api/cloudbase';
import { searchPosts } from '../../../src/api/searchService';

// 云函数入口在模块顶层 require 云端 SDK；本套件只测 loadCache/检索纯逻辑，
// 注入虚拟 SDK 以避免依赖未安装的 @cloudbase/node-sdk（不触碰被 mock 的 DB 消费面）。
jest.mock('@cloudbase/node-sdk', () => ({
    init: jest.fn(() => ({ database: jest.fn() })),
    SYMBOL_CURRENT_ENV: 'current-env',
}), { virtual: true });

jest.mock('../../../src/api/cloudbase', () => ({
    ensureDB: jest.fn(),
    getApp: jest.fn(),
}));

interface ForumRow {
    _id: string;
    title: string;
    titleEn?: string;
    content: string;
    contentEn?: string;
    tagName?: string;
    tagNameEn?: string;
    createdAt: number;
}

interface SearchItem {
    _id: string;
    title: string;
    titleEn: string;
    contentPreview: string;
}

interface SearchResult {
    items: SearchItem[];
    total: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
    terms: string[];
    displayTerms: string[];
    filteredOut: number;
}

const feature = loadFeature(path.join(__dirname, 'forum-search.feature'));

function fixture(): ForumRow[] {
    const rows: ForumRow[] = [
        {
            _id: 'seo-guide',
            title: '搜索引擎优化指南',
            titleEn: 'Search Engine Optimization Guide',
            content: '本文介绍搜索索引优化的基础',
            contentEn: 'This article explains search engine optimization basics',
            tagName: '精华专栏',
            createdAt: 5,
        },
        {
            _id: 'city-rampage',
            title: '城市破坏记录',
            titleEn: 'City Rampage Log',
            content: '游戏魔法在城市中运行',
            contentEn: 'A giantess walks through the city',
            createdAt: 4,
        },
        {
            _id: 'weak-match',
            title: '搜索优化',
            content: '搜索 与 优化',
            contentEn: 'search and optimization',
            createdAt: 3,
        },
    ];
    for (let index = 0; index < 4; index += 1) {
        rows.push({
            _id: `engine-${index}`,
            title: `引擎 ${index}`,
            content: `引擎 相关内容 ${index}`,
            createdAt: index,
        });
    }
    return rows;
}

function makeFakeDb(total: number, maxBatch: number) {
    const docs = Array.from({ length: total }, (_, index) => ({ _id: `row-${index}` }));
    return {
        collection() {
            return {
                count: async () => ({ total }),
                skip(offset: number) {
                    return {
                        limit(limit: number) {
                            return {
                                get: async () => ({
                                    data: docs.slice(offset, offset + Math.min(limit, maxBatch)),
                                }),
                            };
                        },
                    };
                },
            };
        },
    };
}

interface CountingDb {
    collection: () => {
        count: () => Promise<{ total: number }>;
        skip: (offset: number) => {
            limit: (limit: number) => {
                get: () => Promise<{ data: ForumRow[] }>;
            };
        };
    };
}

function makeCountingDb(docs: ForumRow[]): { db: CountingDb; stats: { count: number; get: number } } {
    const stats = { count: 0, get: 0 };
    const db: CountingDb = {
        collection() {
            return {
                count: async () => {
                    stats.count += 1;
                    return { total: docs.length };
                },
                skip(offset: number) {
                    return {
                        limit(limit: number) {
                            return {
                                get: async () => {
                                    stats.get += 1;
                                    return { data: docs.slice(offset, offset + limit) };
                                },
                            };
                        },
                    };
                },
            };
        },
    };
    return { db, stats };
}

interface LoadedCache {
    index: unknown;
    rowsById: unknown;
    builtAt: number;
}

function freshLoadCache(): (db: CountingDb) => Promise<LoadedCache> {
    let mod: { loadCache: (db: CountingDb) => Promise<LoadedCache> };
    jest.isolateModules(() => {
        mod = require('../../../cloudfunctions/gm-forum-search/index.js');
    });
    return mod!.loadCache;
}

let rows: ForumRow[] = [];
let searchIndex: ReturnType<typeof buildSearchData>['index'];
let rowsById: Map<string, ForumRow>;
let firstPage: SearchResult;
let secondPage: SearchResult;
let emptyResult: SearchResult;
let fakeDb: ReturnType<typeof makeFakeDb>;
let fetchedRows: ForumRow[] = [];

function ids(result: SearchResult): string[] {
    return result.items.map((item) => item._id);
}

defineFeature(feature, (test) => {
    test('长问句剥离疑问词后仍能召回', ({ given, when, then, and }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以长问句 "(.*)" 搜索$/, (query: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, 20);
        });

        then(/^长问句结果包含帖子 "(.*)"$/, (id: string) => {
            expect(ids(firstPage)).toContain(id);
        });

        and(/^展示词回显包含整段 "(.*)"$/, (term: string) => {
            expect(firstPage.displayTerms).toContain(term);
        });

        and('展示词回显不含疑问词', () => {
            expect(firstPage.displayTerms).not.toContain('请问');
            expect(firstPage.displayTerms).not.toContain('如何');
            expect(tokenizeQuery('请问如何做搜索引擎优化')).not.toContain('如何');
        });
    });

    test('中文标题命中', ({ given, when, then }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以中文词 "(.*)" 搜索$/, (query: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, 20);
        });

        then(/^中文标题检索结果包含帖子 "(.*)"$/, (id: string) => {
            expect(ids(firstPage)).toContain(id);
        });
    });

    test('英文标题命中', ({ given, when, then }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以英文词 "(.*)" 搜索$/, (query: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, 20);
        });

        then(/^英文标题检索结果包含帖子 "(.*)"$/, (id: string) => {
            expect(ids(firstPage)).toContain(id);
        });
    });

    test('英文正文命中', ({ given, when, then }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以英文词 "(.*)" 搜索$/, (query: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, 20);
        });

        then(/^英文正文命中帖子 "(.*)"$/, (id: string) => {
            expect(ids(firstPage)).toContain(id);
        });
    });

    test('长查询命中门槛生效', ({ given, when, then, and }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以长问句 "(.*)" 搜索$/, (query: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, 20);
        });

        then(/^命中门槛过滤掉弱相关帖子 "(.*)"$/, (id: string) => {
            expect(ids(firstPage)).not.toContain(id);
            expect(firstPage.filteredOut).toBeGreaterThan(0);
        });

        and(/^强相关帖子 "(.*)" 仍在结果中$/, (id: string) => {
            expect(ids(firstPage)).toContain(id);
        });
    });

    test('total 是真实命中数而不是本页条数', ({ given, when, then, and }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以关键词 "(.*)" 分页搜索每页 (\d+) 条$/, (query: string, pageSize: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, Number(pageSize));
        });

        then(/^首页返回 (\d+) 条但 total 为 (\d+)$/, (returned: string, total: string) => {
            expect(firstPage.items).toHaveLength(Number(returned));
            expect(firstPage.total).toBe(Number(total));
        });

        and(/^首页 hasMore 为 (true|false)$/, (value: string) => {
            expect(firstPage.hasMore).toBe(value === 'true');
        });
    });

    test('分页不重复', ({ given, when, and, then }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以关键词 "(.*)" 搜索第 (\d+) 页每页 (\d+) 条$/, (query: string, page: string, pageSize: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, Number(page), Number(pageSize));
        });

        and(/^以关键词 "(.*)" 搜索第 (\d+) 页每页 (\d+) 条$/, (query: string, page: string, pageSize: string) => {
            secondPage = searchRows(searchIndex, rowsById, query, Number(page), Number(pageSize));
        });

        then('两页帖子 id 不重复', () => {
            const overlap = ids(firstPage).filter((id) => ids(secondPage).includes(id));
            expect(overlap).toEqual([]);
            expect(firstPage.total).toBe(secondPage.total);
        });
    });

    test('空查询返回空', ({ given, when, then }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when('以空查询搜索', () => {
            emptyResult = searchRows(searchIndex, rowsById, '', 1, 20);
        });

        then(/^返回空结果且 total 为 (\d+)$/, (total: string) => {
            expect(emptyResult.items).toEqual([]);
            expect(emptyResult.total).toBe(Number(total));
        });
    });

    test('结果项回填论坛行字段', ({ given, when, then, and }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以中文词 "(.*)" 搜索$/, (query: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, 20);
        });

        then(/^结果项 "(.*)" 的 title 是非空字符串$/, (id: string) => {
            const item = firstPage.items.find((entry) => entry._id === id);
            expect(item).toBeDefined();
            expect(typeof item!.title).toBe('string');
            expect(item!.title.length).toBeGreaterThan(0);
        });

        and(/^结果项 "(.*)" 的 contentPreview 非空且不含对象字符串$/, (id: string) => {
            const item = firstPage.items.find((entry) => entry._id === id);
            expect(item).toBeDefined();
            expect(typeof item!.contentPreview).toBe('string');
            expect(item!.contentPreview.length).toBeGreaterThan(0);
            expect(item!.contentPreview).not.toContain('[object Object]');
        });

        and(/^结果项 "(.*)" 的标题与入参行一致$/, (id: string) => {
            const item = firstPage.items.find((entry) => entry._id === id);
            const source = rows.find((row) => row._id === id);
            expect(item).toBeDefined();
            expect(source).toBeDefined();
            expect(item!.title).toBe(source!.title);
        });
    });

    test('只靠标签词命中', ({ given, when, then }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以标签词 "(.*)" 搜索$/, (query: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, 20);
        });

        then(/^标签检索结果包含帖子 "(.*)"$/, (id: string) => {
            expect(ids(firstPage)).toContain(id);
        });
    });

    test('pageSize 超上限被收敛', ({ given, when, then }) => {
        given('论坛搜索夹具', () => {
            rows = fixture();
            ({ index: searchIndex, rowsById } = buildSearchData(rows));
        });

        when(/^以关键词 "(.*)" 请求每页 (\d+) 条$/, (query: string, pageSize: string) => {
            firstPage = searchRows(searchIndex, rowsById, query, 1, Number(pageSize));
        });

        then(/^返回的 pageSize 为 (\d+)$/, (pageSize: string) => {
            expect(firstPage.pageSize).toBe(Number(pageSize));
        });
    });

    test('分页循环拉全量', ({ given, when, then }) => {
        given('伪造数据库共 1200 条每页最多返回 500 条', () => {
            fakeDb = makeFakeDb(1200, 500);
        });

        when('调用 fetchAllRows 全量拉取', async () => {
            fetchedRows = await fetchAllRows(fakeDb, COL.forum_posts, 2000);
        });

        then(/^拉取结果条数为 (\d+)$/, (total: string) => {
            expect(fetchedRows).toHaveLength(Number(total));
        });
    });

    test('TTL 内重复加载缓存只拉取一次', ({ given, when, then, and }) => {
        let loadCache: (db: CountingDb) => Promise<LoadedCache>;
        let stats: { count: number; get: number };
        let db: CountingDb;
        let loaded: LoadedCache;

        given('可计数的论坛搜索数据库', () => {
            loadCache = freshLoadCache();
            ({ db, stats } = makeCountingDb(fixture().map((row) => ({ ...row }))));
        });

        when('同一数据库连续两次加载搜索缓存', async () => {
            await loadCache(db);
            loaded = await loadCache(db);
        });

        then('fetchAllRows 仅拉取 1 次', () => {
            expect(stats.count).toBe(1);
            expect(stats.get).toBe(1);
        });

        and('缓存对象包含 index、rowsById、builtAt', () => {
            expect(loaded).toHaveProperty('index');
            expect(loaded).toHaveProperty('rowsById');
            expect(loaded).toHaveProperty('builtAt');
        });
    });

    test('TTL 过期后重新拉取', ({ given, when, then }) => {
        let loadCache: (db: CountingDb) => Promise<LoadedCache>;
        let stats: { count: number; get: number };
        let db: CountingDb;
        let nowSpy: jest.SpyInstance;
        let clock = 1_000_000;
        const advance = (ms: number) => {
            clock += ms;
        };

        given('可计数的论坛搜索数据库并冻结初始时钟', () => {
            loadCache = freshLoadCache();
            ({ db, stats } = makeCountingDb(fixture().map((row) => ({ ...row }))));
            nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
        });

        when('首次加载后把时钟推进超过 TTL 再加载', async () => {
            await loadCache(db);
            advance(5 * 60 * 1000 + 1);
            await loadCache(db);
        });

        then('fetchAllRows 累计拉取 2 次', () => {
            expect(stats.count).toBe(2);
            expect(stats.get).toBe(2);
            nowSpy.mockRestore();
        });
    });

    test('并发加载共享同一次拉取', ({ given, when, then }) => {
        let loadCache: (db: CountingDb) => Promise<LoadedCache>;
        let stats: { count: number; get: number };
        let db: CountingDb;
        let first: LoadedCache;
        let second: LoadedCache;

        given('可计数的论坛搜索数据库用于并发', () => {
            loadCache = freshLoadCache();
            ({ db, stats } = makeCountingDb(fixture().map((row) => ({ ...row }))));
        });

        when('同一数据库并发两次加载搜索缓存', async () => {
            [first, second] = await Promise.all([loadCache(db), loadCache(db)]);
        });

        then('fetchAllRows 并发下仅拉取 1 次', () => {
            expect(stats.count).toBe(1);
            expect(stats.get).toBe(1);
            expect(first).toBe(second);
        });
    });

    test('相同相关度按真实发布时间倒序', ({ given, when, then }) => {
        let index: ReturnType<typeof buildSearchIndex>;
        let result: ReturnType<typeof searchDocuments>;

        given('两篇相关度相同但时间格式不同的文档', () => {
            index = buildSearchIndex([
                { _id: 'iso-old', title: '引擎', status: 'published', publishedAt: '2023-01-01T00:00:00.000Z' },
                { _id: 'num-new', title: '引擎', status: 'published', publishedAt: 1700000000000 },
            ]);
        });

        when('按引擎检索这两篇文档', () => {
            result = searchDocuments(index, '引擎', 1, 10);
        });

        then('较新的文档排在前', () => {
            expect(result.items.map((item) => String(item._id))).toEqual(['num-new', 'iso-old']);
        });
    });

    test('云函数空 result 时搜索失败', ({ given, when, then }) => {
        let firstError: unknown;
        let secondError: unknown;

        given('云函数依次返回空 result 与 undefined', () => {
            const callFunction = jest.fn();
            callFunction.mockResolvedValueOnce({});
            callFunction.mockResolvedValueOnce({ result: undefined });
            (getApp as jest.Mock).mockReturnValue({ callFunction });
        });

        when(/^调用 searchPosts 搜索 "(.*)"$/, async (query: string) => {
            firstError = await searchPosts(query).then(() => null, (error) => error);
            secondError = await searchPosts(query).then(() => null, (error) => error);
        });

        then('searchPosts 以 forum-search returned empty result 拒绝', () => {
            [firstError, secondError].forEach((error) => {
                expect(error).toBeInstanceOf(Error);
                expect((error as Error).message).toContain('forum-search returned empty result');
            });
        });
    });
});
