import type { ForumComment } from '../types';

export type CommentTreeNode = ForumComment & { children: CommentTreeNode[] };

/** Build a threaded comment tree from a flat array. Each level sorted by createdAt ascending. */
export function buildCommentTree(comments: ForumComment[]): CommentTreeNode[] {
    const map = new Map<string, CommentTreeNode>();
    // Create nodes with empty children
    for (const c of comments) {
        if (c._id) {
            map.set(c._id, { ...c, children: [] });
        }
    }
    const roots: CommentTreeNode[] = [];
    // Link children to parents
    for (const c of comments) {
        const node = map.get(c._id!);
        if (!node) continue;
        if (c.parentId && map.has(c.parentId)) {
            map.get(c.parentId)!.children.push(node);
        } else {
            roots.push(node);
        }
    }
    // Sort each level by createdAt ascending
    const sortByCreated = (a: ForumComment, b: ForumComment) => a.createdAt - b.createdAt;
    roots.sort(sortByCreated);
    for (const node of roots) {
        sortChildren(node);
    }
    return roots;
}

function sortChildren(node: CommentTreeNode): void {
    node.children.sort((a, b) => a.createdAt - b.createdAt);
    for (const child of node.children) {
        sortChildren(child);
    }
}
