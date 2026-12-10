/**
 * 死通知（postId 指向的帖子已不存在）识别口径 —— 纯逻辑。
 *
 * 原为 `scripts/deadNotifications.cjs`（配合 GTS 清理脚本使用）；脚本按方案 §1.5
 * 标记为 X（不移植）后，测试仍需要扫描/删除判定逻辑，故迁移到 test helper，行为不变。
 *
 * 口径：
 *   - postId 缺失或空串 => 非帖级通知，永不算死通知
 *   - postId 有值且帖子集合查不到对应 _id => 死通知
 *   - 帖子查询失败 => 整批视为「未知」，不计入死通知（fail-open）
 */

const BATCH_SIZE = 100;

interface DeadNotificationContext {
    db: any;
    command: any;
    names: { notifications: string; posts: string };
}

interface DeadRow {
    _id: string;
    postId: string;
    type?: string;
    isRead?: boolean;
    targetUsername?: string;
    createdAt?: number;
}

function unique<T>(values: T[]): T[] {
    return Array.from(new Set(values.filter(Boolean)));
}

async function chunkLookupExistingPosts(db: any, command: any, postsCollection: string, postIds: string[]): Promise<Set<string>> {
    const existing = new Set<string>();
    for (let start = 0; start < postIds.length; start += 100) {
        const chunk = postIds.slice(start, start + 100);
        const snap = await db
            .collection(postsCollection)
            .where({ _id: command.in(chunk) })
            .field({ _id: true })
            .limit(chunk.length)
            .get();
        (snap && snap.data ? snap.data : []).forEach((row: { _id?: string }) => {
            if (row && row._id) existing.add(row._id);
        });
    }
    return existing;
}

export async function scanDeadNotifications(ctx: DeadNotificationContext, options: any = {}): Promise<any> {
    const { db, command, names } = ctx;
    const batch = options.batch || BATCH_SIZE;
    const max = options.max || Infinity;
    const onProgress = options.onProgress || (() => {});
    const dead: DeadRow[] = [];
    let totalScanned = 0;
    let withPostId = 0;
    let skippedNoPostId = 0;
    let lookupFailures = 0;
    let lastId = '';

    while (dead.length < max) {
        const where = lastId ? { _id: command.gt(lastId) } : {};
        const snap = await db
            .collection(names.notifications)
            .where(where)
            .orderBy('_id', 'asc')
            .limit(batch)
            .get();
        const rows: DeadRow[] = snap && snap.data ? snap.data : [];
        if (rows.length === 0) break;
        lastId = rows[rows.length - 1]._id;
        totalScanned += rows.length;

        const candidates: DeadRow[] = [];
        rows.forEach((row) => {
            if (!row || typeof row.postId !== 'string' || row.postId.length === 0) {
                skippedNoPostId += 1;
                return;
            }
            withPostId += 1;
            candidates.push(row);
        });

        if (candidates.length === 0) {
            onProgress({ totalScanned, deadCount: dead.length, skippedNoPostId });
            continue;
        }

        let existing: Set<string>;
        try {
            existing = await chunkLookupExistingPosts(
                db,
                command,
                names.posts,
                unique(candidates.map((row) => row.postId)),
            );
        } catch (error: any) {
            lookupFailures += 1;
            onProgress({ totalScanned, deadCount: dead.length, skippedNoPostId, lookupError: String(error.message || error) });
            continue;
        }

        candidates.forEach((row) => {
            if (existing.has(row.postId)) return;
            if (dead.length >= max) return;
            dead.push({
                _id: row._id,
                postId: row.postId,
                type: row.type || '',
                isRead: row.isRead === true,
                targetUsername: row.targetUsername || '',
                createdAt: row.createdAt || 0,
            });
        });

        onProgress({ totalScanned, deadCount: dead.length, skippedNoPostId });
    }

    return {
        totalScanned,
        withPostId,
        skippedNoPostId,
        lookupFailures,
        dead,
        deadPostIds: Array.from(new Set(dead.map((row) => row.postId))),
    };
}

export async function deleteDeadBatch(ctx: DeadNotificationContext, deadRows: DeadRow[]): Promise<any> {
    const { db, command, names } = ctx;
    const postIds = unique(deadRows.map((row) => row.postId));
    const existing = await chunkLookupExistingPosts(db, command, names.posts, postIds);
    const deletable = deadRows.filter((row) => !existing.has(row.postId));
    if (deletable.length === 0) return { deleted: 0, ids: [], revived: deadRows.length };

    const result = await db
        .collection(names.notifications)
        .where({ _id: command.in(deletable.map((row) => row._id)) })
        .remove();

    return {
        deleted: deletable.length,
        ids: deletable.map((row) => row._id),
        revived: deadRows.length - deletable.length,
        removed: result && typeof result.deleted === 'number' ? result.deleted : null,
    };
}
