import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pagination, Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { SearchResultCard } from '../components/search/SearchResultCard';
import { PageHelmet } from '../components/seo/PageHelmet';
import * as ForumService from '../api/forumService';
import type { ForumPost } from '../types';
import { useForumI18n, t, ForumLanguageKey } from '../i18n/useForumI18n';
import { useMessage } from '../hooks/useAntdStatic';
import './SearchPage.scss';

export function SearchPage() {
    const { currentLang } = useForumI18n();
    const message = useMessage();
    const [searchParams, setSearchParams] = useSearchParams();
    const queryFromUrl = searchParams.get('q') || '';

    const [query, setQuery] = useState(queryFromUrl);
    const [results, setResults] = useState<ForumPost[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(false);
    const [displayTerms, setDisplayTerms] = useState<string[]>([]);
    const [searchTerms, setSearchTerms] = useState<string[]>([]);
    const pageSize = 10;

    useEffect(() => {
        setQuery(queryFromUrl);
        if (queryFromUrl.trim()) {
            doSearch(queryFromUrl.trim(), 1);
        } else {
            setResults([]);
            setTotal(0);
            setDisplayTerms([]);
            setSearchTerms([]);
        }
    }, [queryFromUrl]);

    const doSearch = async (q: string, p: number) => {
        setLoading(true);
        try {
            const result = await ForumService.searchPosts(q, p, pageSize);
            setResults(result.posts);
            setTotal(result.total);
            setPage(p);
            setDisplayTerms(result.displayTerms);
            setSearchTerms(result.terms);
        } catch (_e) {
            console.warn('Search failed:', _e);
            message.error(t(ForumLanguageKey.FailedToLoad));
        } finally {
            setLoading(false);
        }
    };

    const handleSearch = (value: string) => {
        setPage(1);
        setSearchParams({ q: value.trim() });
    };

    const siteNameZh = '游戏魔法 论坛';
    const siteNameEn = 'GameMagic Forum';
    const siteName = currentLang === 'en' ? siteNameEn : siteNameZh;
    const searchTitle = queryFromUrl
        ? t(ForumLanguageKey.SearchResults, queryFromUrl) + ' — ' + siteName
        : t(ForumLanguageKey.SearchTitle) + ' — ' + siteName;

    return (
        <>
            <PageHelmet
                title={searchTitle}
                description={queryFromUrl ? t(ForumLanguageKey.SearchResults, queryFromUrl) + ' - ' + siteName : undefined}
                noIndex={true}
            />
        <div className="search-page">
            <div className="search-page-header">
                <h2 className="search-page-title">{t(ForumLanguageKey.SearchTitle)}</h2>
                <Input.Search
                    placeholder={t(ForumLanguageKey.SearchPlaceholder)}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onSearch={handleSearch}
                    size="large"
                    prefix={<SearchOutlined />}
                    className="search-page-input"
                    allowClear
                />
            </div>

            {queryFromUrl && (
                <div className="search-page-info">
                    {t(ForumLanguageKey.SearchResults)} "{queryFromUrl}"{loading ? '' : ` ${t(ForumLanguageKey.SearchResultCount, String(total))}`}
                </div>
            )}

            {!loading && displayTerms.length > 0 && (
                <div className="search-page-info">
                    {currentLang === 'en' ? 'Interpreted as: ' : '理解为这些词：'}
                    {displayTerms.join(' / ')}
                </div>
            )}

            {loading ? (
                <div className="loading-spinner">{t(ForumLanguageKey.Loading)}</div>
            ) : results.length === 0 && queryFromUrl ? (
                <div className="empty-state">
                    <div className="empty-icon">🔍</div>
                    <p>{t(ForumLanguageKey.SearchNoResults)}</p>
                </div>
            ) : (
                <div className="search-results">
                    {results.map((post) => (
                        <SearchResultCard
                            key={post._id}
                            post={post}
                            keyword={queryFromUrl}
                            terms={Array.from(new Set([...displayTerms, ...searchTerms]))}
                        />
                    ))}
                </div>
            )}

            {total > pageSize && (
                <div className="pagination-wrapper">
                    <Pagination
                        current={page}
                        total={total}
                        pageSize={pageSize}
                        onChange={(p) => doSearch(queryFromUrl, p)}
                        showSizeChanger={false}
                        showTotal={(total) => t(ForumLanguageKey.Total, String(total))}
                    />
                </div>
            )}
        </div>
        </>
    );
}
