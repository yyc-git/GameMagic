export interface WrapResult {
    content: string;
    selectionStart: number;
    selectionEnd: number;
}

/**
 * 用成对标记包裹选区；有选区时包裹后仍选中原内容，无选区时插入成对标记并把光标放到中间。
 */
export function wrapSelection(
    content: string,
    selectionStart: number,
    selectionEnd: number,
    prefix: string,
    suffix: string,
): WrapResult {
    const length = content.length;
    const clamp = (value: number) => Math.min(Math.max(0, value), length);
    let start = clamp(selectionStart);
    let end = clamp(selectionEnd);
    if (start > end) {
        [start, end] = [end, start];
    }

    const before = content.slice(0, start);
    const selected = content.slice(start, end);
    const after = content.slice(end);

    return {
        content: before + prefix + selected + suffix + after,
        selectionStart: start + prefix.length,
        selectionEnd: end + prefix.length,
    };
}
