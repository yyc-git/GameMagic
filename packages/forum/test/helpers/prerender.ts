/**
 * 首页预渲染（<noscript>）纯逻辑。
 *
 * 原为 `scripts/generate-prerender.js` 的导出函数；该 GTS 构建脚本按方案 §1.5
 * 标记为 X（不移植）后，测试仍需要这些纯函数，故迁移到 test helper，行为不变。
 */

import { getPostList } from '../../src/api/forumService';
import { AUTO_PATROL_AUTHOR_ID } from '../../src/constants';

export interface PrerenderPost {
    title: string;
    authorName: string;
    _id: string;
}

export function escapeHtml(str: string): string {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export function generatePrerenderHtml(posts: PrerenderPost[], siteName: string): string {
    const lines: string[] = [];
    lines.push('<noscript>');
    lines.push('    <div class="seo-prerender">');
    lines.push('      <h1>' + escapeHtml(siteName) + '</h1>');
    lines.push('      <ul class="post-list-static">');

    for (const post of posts) {
        lines.push(
            '        <li>' +
            '<a href="#/post/' + escapeHtml(post._id) + '">' +
            escapeHtml(post.title) +
            '</a>' +
            '<span>—— ' + escapeHtml(post.authorName) + '</span>' +
            '</li>'
        );
    }

    lines.push('      </ul>');
    lines.push('    </div>');
    lines.push('  </noscript>');
    return lines.join('\n');
}

export function injectPrerenderHtml(html: string, prerenderBlock: string): string {
    const rootDivRegex = /(<div\s+id="root"\s*>)([\s\S]*?)(<\/div>)/i;
    return html.replace(rootDivRegex, function (match, open, inner, close) {
        return open + '\n  ' + prerenderBlock + inner + close;
    });
}

export async function fetchPrerenderPosts(): Promise<PrerenderPost[]> {
    const result = await getPostList({
        page: 1,
        pageSize: 20,
        orderBy: 'createdAt',
        orderDir: 'desc',
        excludeAuthorIds: [AUTO_PATROL_AUTHOR_ID],
    });
    return (result.posts || []) as unknown as PrerenderPost[];
}
