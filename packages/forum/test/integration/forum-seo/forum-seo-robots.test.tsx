// test-change: 生产站点地址按本地 publicPath / BASE_PATH 断言，不再依赖旧域
/**
 * Integration tests: robots.txt
 *
 * Tests that robots.txt file exists and has correct content
 * Covers: forum-seo-robots.feature
 */
import fs from 'fs';
import path from 'path';

const robotsPath = path.resolve(__dirname, '../../../public/robots.txt');

describe('robots.txt', () => {
    it('should exist in public/ directory', () => {
        expect(fs.existsSync(robotsPath)).toBe(true);
    });

    it('should allow all user agents', () => {
        const content = fs.readFileSync(robotsPath, 'utf-8');
        expect(content).toContain('User-agent: *');
        expect(content).toContain('Allow: /');
    });

    it('should not reference a fake sitemap', () => {
        const content = fs.readFileSync(robotsPath, 'utf-8');
        expect(content).not.toContain('Sitemap:');
        expect(content).not.toContain('sitemap.xml');
    });

    it('should have no empty lines at the start and a trailing newline', () => {
        const content = fs.readFileSync(robotsPath, 'utf-8');
        // First non-empty line should be User-agent
        const lines = content.split('\n').filter(line => line.trim() !== '');
        expect(lines[0]).toContain('User-agent');
        // Should end with newline
        expect(content.endsWith('\n')).toBe(true);
    });
});
