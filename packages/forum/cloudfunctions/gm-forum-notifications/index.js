'use strict';
let cachedDb = null;
let injectedDb = null;

function getDb() {
    if (injectedDb) return injectedDb;
    if (!cachedDb) {
        const tcb = require('@cloudbase/node-sdk');
        // 🔴 必须用 SDK 的 SYMBOL_CURRENT_ENV：云函数运行时没有 TCB_ENV_ID 环境变量，
        // 传 undefined 会报 INVALID_ENV「Environment not found」。与 forum-mailer 同口径。
        cachedDb = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV }).database();
    }
    return cachedDb;
}

function setDatabaseForTest(database) {
    injectedDb = database;
}

const COLLECTION = 'gm_forum_notifications';
const DELETE_BATCH_SIZE = 100;
const MAX_DELETE_BATCHES = 50;

function getCollectionName(baseName) {
    // 🔴 不能用 envId 字符串猜环境：生产 envId 字面就含 "local"（meta3d-local-...），
    // 早期写法会把生产判成本地 → 去读 xxx_local（不存在）→ 所有操作静默失效。
    // 口径与 forum-mailer 一致：显式 GM_FORUM_DB_ENV，默认 prod（无后缀）。
    const dbEnv = process.env.GM_FORUM_DB_ENV || 'prod';
    return dbEnv === 'local' ? baseName + '_local' : baseName;
}

/**
 * 按 postId 分批删除通知（单批 <=100，循环到删空）。
 * 导出 db 参数以便测试直接把 mock db 喂进来，走真实删除逻辑。
 */
async function deleteByPost(database, collectionName, postId) {
    if (!postId) return { error: 'postId required' };
    let deleted = 0;
    for (let batch = 0; batch < MAX_DELETE_BATCHES; batch += 1) {
        const snap = await database
            .collection(collectionName)
            .where({ postId })
            .field({ _id: true })
            .limit(DELETE_BATCH_SIZE)
            .get();
        const ids = (snap && snap.data ? snap.data : [])
            .map((row) => row && row._id)
            .filter((id) => typeof id === 'string' && id.length > 0);
        if (ids.length === 0) break;
        const res = await database
            .collection(collectionName)
            .where({ _id: database.command.in(ids) })
            .remove();
        const removed = res && typeof res.deleted === 'number' ? res.deleted : ids.length;
        deleted += removed;
        // 0 条删除 = 无进展，立即停止（避免把失败上报成成功、或空转满批次）
        if (removed === 0) break;
    }
    return { ok: true, deleted };
}

exports.deleteByPost = deleteByPost;
exports.__setDatabase = setDatabaseForTest;

exports.main = async (event) => {
    const { action, username } = event;
    const db = getDb();

    if (action !== 'deleteByPost' && !username) {
        return { error: 'username required' };
    }

    const collectionName = getCollectionName(COLLECTION);

    try {
        if (action === 'markAllRead') {
            const res = await db.collection(collectionName)
                .where({ targetUsername: username, isRead: false })
                .update({ isRead: true });
            return { ok: true, updated: res.updated || 0 };
        } else if (action === 'clearAll') {
            const res = await db.collection(collectionName)
                .where({ targetUsername: username })
                .remove();
            return { ok: true, removed: res.deleted || 0 };
        } else if (action === 'markAsReadByPost') {
            const { postId } = event;
            if (!postId) return { error: 'postId required' };
            const res = await db.collection(collectionName)
                .where({ targetUsername: username, postId, isRead: false })
                .update({ isRead: true });
            return { ok: true, updated: res.updated || 0 };
        } else if (action === 'deleteByPost') {
            return deleteByPost(db, collectionName, event.postId);
        }
        return { error: `unknown action: ${action}` };
    } catch (e) {
        console.error('[forum-notifications] error:', e);
        return { error: e.message };
    }
};
