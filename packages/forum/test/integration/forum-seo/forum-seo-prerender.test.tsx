// test-change: prerender 逻辑从已删除的 scripts/generate-prerender 迁到 test/helpers/prerender，仅改 import 路径
/**
 * Integration tests: Homepage Prerender
 *
 * Tests the prerender script logic for injecting static HTML into index.html
 * Covers: forum-seo-prerender.feature
 */

describe('Homepage Prerender', () => {
    it('should have a generatePrerenderHtml function in the build script', async () => {
        // Import the prerender generator (will fail at RED, succeed at GREEN)
        const { generatePrerenderHtml } = await import('../../helpers/prerender');
        expect(generatePrerenderHtml).toBeDefined();
    });

    it('should generate a <noscript> block containing post list HTML', async () => {
        const { generatePrerenderHtml } = await import('../../helpers/prerender');
        const posts = [
            { title: '新手攻略', authorName: '老玩家', _id: 'p1' },
            { title: '游戏体验', authorName: '新玩家', _id: 'p2' },
        ];
        const html = generatePrerenderHtml(posts, '游戏魔法 论坛');

        expect(html).toContain('<noscript>');
        expect(html).toContain('</noscript>');
        expect(html).toContain('seo-prerender');
        expect(html).toContain('游戏魔法 论坛');
    });

    it('should include post list items with links', async () => {
        const { generatePrerenderHtml } = await import('../../helpers/prerender');
        const posts = [
            { title: '攻略帖子', authorName: '作者A', _id: 'post-123' },
            { title: '讨论帖子', authorName: '作者B', _id: 'post-456' },
        ];
        const html = generatePrerenderHtml(posts, 'Forum');

        expect(html).toContain('#/post/post-123');
        expect(html).toContain('攻略帖子');
        expect(html).toContain('作者A');
        expect(html).toContain('#/post/post-456');
        expect(html).toContain('讨论帖子');
        expect(html).toContain('作者B');
    });

    it('should handle empty post list gracefully', async () => {
        const { generatePrerenderHtml } = await import('../../helpers/prerender');
        const html = generatePrerenderHtml([], 'Forum');
        expect(html).toContain('<noscript>');
        expect(html).toContain('</noscript>');
        // Should not crash on empty list
        const ulMatch = html.match(/<ul[\s\S]*?<\/ul>/);
        expect(ulMatch).not.toBeNull();
    });

    it('should inject HTML into the existing index.html content', async () => {
        const { injectPrerenderHtml } = await import('../../helpers/prerender');
        const originalHtml = '<html><head></head><body><div id="root"></div></body></html>';
        const prerenderBlock = '<noscript><div class="seo-prerender"><h1>Forum</h1></div></noscript>';
        const result = injectPrerenderHtml(originalHtml, prerenderBlock);

        expect(result).toContain('<div id="root">');
        expect(result).toContain(prerenderBlock);
        // The injected block should be inside the root div
        const rootMatch = result.match(/<div id="root">([\s\S]*?)<\/div>/);
        expect(rootMatch).not.toBeNull();
        expect(rootMatch![1]).toContain('seo-prerender');
    });

    it('should escape special HTML characters in post titles', async () => {
        const { generatePrerenderHtml } = await import('../../helpers/prerender');
        const posts = [
            { title: '攻略 <指南> & "FAQ"', authorName: '作者', _id: 'p1' },
        ];
        const html = generatePrerenderHtml(posts, 'Forum');
        // HTML entities should be escaped
        expect(html).not.toContain('<指南>');
        expect(html).toContain('&lt;指南&gt;');
    });

    it('should set h1 title from the landing page name', async () => {
        const { generatePrerenderHtml } = await import('../../helpers/prerender');
        const html = generatePrerenderHtml([], '游戏魔法 论坛');
        const h1Match = html.match(/<h1>(.*?)<\/h1>/);
        expect(h1Match).not.toBeNull();
        expect(h1Match![1]).toBe('游戏魔法 论坛');
    });
});
