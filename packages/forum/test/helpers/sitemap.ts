/**
 * sitemap.xml 生成纯逻辑。
 *
 * 原为 `scripts/generate-sitemap.js` 的导出函数；该 GTS 构建脚本按方案 §1.5
 * 标记为 X（不移植）后，测试仍需要这些纯函数，故迁移到 test helper，行为不变。
 */

export interface SitemapPost {
    _id: string;
    updatedAt: number;
}

export interface SitemapTag {
    name: string;
}

export function escapeXml(str: string): string {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

export function generateSitemapXml(posts: SitemapPost[], tags: SitemapTag[], baseUrl: string): string {
    const lines: string[] = [];
    lines.push('<?xml version="1.0" encoding="UTF-8"?>');
    lines.push('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');

    lines.push('  <url>');
    lines.push('    <loc>' + escapeXml(baseUrl) + '/#/</loc>');
    lines.push('    <changefreq>daily</changefreq>');
    lines.push('    <priority>1.0</priority>');
    lines.push('  </url>');

    for (const post of posts) {
        const lastmod = post.updatedAt
            ? new Date(post.updatedAt).toISOString()
            : new Date().toISOString();
        lines.push('  <url>');
        lines.push('    <loc>' + escapeXml(baseUrl) + '/#/post/' + escapeXml(post._id) + '</loc>');
        lines.push('    <lastmod>' + lastmod + '</lastmod>');
        lines.push('    <changefreq>weekly</changefreq>');
        lines.push('    <priority>0.8</priority>');
        lines.push('  </url>');
    }

    for (const tag of tags) {
        const tagName = encodeURIComponent(tag.name);
        lines.push('  <url>');
        lines.push('    <loc>' + escapeXml(baseUrl) + '/#/tag/' + escapeXml(tagName) + '</loc>');
        lines.push('    <changefreq>weekly</changefreq>');
        lines.push('    <priority>0.6</priority>');
        lines.push('  </url>');
    }

    lines.push('</urlset>');
    return lines.join('\n');
}
