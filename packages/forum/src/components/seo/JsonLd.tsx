import React from 'react';

export interface JsonLdProps {
    data: Record<string, unknown>;
}

/**
 * JsonLd — Renders a JSON-LD structured data script tag
 * for search engine schema.org markup.
 *
 * Example usage:
 *   <JsonLd data={{
 *     "@context": "https://schema.org",
 *     "@type": "WebSite",
 *     name: "游戏魔法 论坛",
 *   }} />
 */
export function JsonLd({ data }: JsonLdProps) {
    return (
        <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
        />
    );
}
