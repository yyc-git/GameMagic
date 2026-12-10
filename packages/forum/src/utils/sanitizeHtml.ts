/**
 * 基本 HTML 清理：移除脚本标签和危险属性
 * 用于 dangerouslySetInnerHTML 前的安全防护
 */
export function sanitizeHtml(html: string): string {
    if (!html) return html;
    let sanitized = html;
    // Remove <script> tags (with content)
    sanitized = sanitized.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
    // Remove malformed <script> opening tags
    sanitized = sanitized.replace(/<script[^>]*>/gi, '');
    // Remove event handler attributes (onerror, onload, onclick, etc.)
    sanitized = sanitized.replace(/\s+on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    // Remove javascript: URLs
    sanitized = sanitized.replace(/javascript\s*:/gi, '');
    // Remove <iframe> tags (with content)
    sanitized = sanitized.replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '');
    return sanitized;
}
