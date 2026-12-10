import React from 'react';
import { Helmet } from 'react-helmet-async';

export interface PageHelmetProps {
    /** Full title string (e.g. "游戏魔法 论坛 — 玩家社区") */
    title: string;
    /** Meta description content */
    description?: string;
    /** OG type (e.g. 'website' | 'article') */
    ogType?: string;
    /** OG locale (e.g. 'zh_CN' | 'en_US') */
    ogLocale?: string;
    /** OG article:published_time (ISO string, for post detail pages) */
    ogArticlePublishedTime?: string;
    /** OG article:author (for post detail pages) */
    ogArticleAuthor?: string;
    /** Whether to include Twitter Card tags */
    twitterCard?: boolean;
    /** Canonical URL */
    canonicalUrl?: string;
    /** noindex directive */
    noIndex?: boolean;
}

/**
 * PageHelmet — Adds dynamic <title>, <meta>, Open Graph, and Twitter Card tags
 * to the document <head> using react-helmet-async.
 */
export function PageHelmet({
    title,
    description,
    ogType = 'website',
    ogLocale,
    ogArticlePublishedTime,
    ogArticleAuthor,
    twitterCard = false,
    canonicalUrl,
    noIndex = false,
}: PageHelmetProps) {
    const siteNameZh = '游戏魔法 论坛';
    const siteNameEn = 'GameMagic Forum';

    return (
        <Helmet>
            <title>{title}</title>
            {description && <meta name="description" content={description} />}

            {/* Open Graph */}
            <meta property="og:title" content={title} />
            {description && <meta property="og:description" content={description} />}
            <meta property="og:type" content={ogType} />
            <meta property="og:site_name" content={siteNameZh} />
            {ogLocale && <meta property="og:locale" content={ogLocale} />}
            {canonicalUrl && <meta property="og:url" content={canonicalUrl} />}

            {/* Article-specific OG */}
            {ogArticlePublishedTime && (
                <meta property="article:published_time" content={ogArticlePublishedTime} />
            )}
            {ogArticleAuthor && (
                <meta property="article:author" content={ogArticleAuthor} />
            )}

            {/* Twitter Card — each meta tag must be direct child of <Helmet>, no Fragment */}
            {twitterCard && <meta name="twitter:card" content="summary" />}
            {twitterCard && <meta name="twitter:title" content={title} />}
            {twitterCard && description && <meta name="twitter:description" content={description} />}

            {/* Canonical URL */}
            {canonicalUrl && <link rel="canonical" href={canonicalUrl} />}

            {/* noindex */}
            {noIndex && <meta name="robots" content="noindex" />}
        </Helmet>
    );
}
