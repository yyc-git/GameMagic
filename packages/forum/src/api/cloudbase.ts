/**
 * CloudBase 初始化与数据库操作
 */
import tcb from "@cloudbase/js-sdk";
import { ENV_ID } from './config';

// TODO: CloudBase SDK 类型不完善，暂用 any，后续可补充 typed wrapper
let app: any = null;
let db: any = null;

// 测试注入口（纯增量）：允许 BDD 注入内存假 DB / UID provider；生产默认路径不变
let testDbOverride: any = null;
let testUidProvider: (() => Promise<string>) | null = null;

export function __setDBForTest(nextDb: any): void {
    testDbOverride = nextDb;
}

export function __setUIDProviderForTest(provider: (() => Promise<string>) | null): void {
    testUidProvider = provider;
}

// 确保 tcb.init 全局只调用一次，避免 "every cloudbase instance should has only one auth object" 警告
const _tcbInit = tcb.init.bind(tcb);
let _tcbInitialized = false;
(tcb as any).init = (config: any) => {
    if (_tcbInitialized) return app;
    _tcbInitialized = true;
    try {
        app = _tcbInit(config);
    } catch (e) {
        console.warn('[cloudbase] tcb.init monkey-patch: original init failed, trying direct fallback:', e);
        try {
            app = (tcb as any)(config);
        } catch (e2) {
            console.warn('[cloudbase] tcb.init monkey-patch: fallback also failed:', e2);
            _tcbInitialized = false;
            throw e;
        }
    }
    return app;
};

export async function initCloudBase(): Promise<void> {
    if (app && db) return;
    app = tcb.init({ env: ENV_ID, region: 'ap-shanghai' });
    await app.auth({ persistence: 'local' }).anonymousAuthProvider().signIn();
    db = app.database();
}

let initPromise: Promise<void> | null = null;
let initError: Error | null = null;

export async function ensureDB(): Promise<any> {
    if (testDbOverride) return testDbOverride;
    // [DIAG] expose db on window for E2E diagnostic access
    if (db) {
        (window as any).__DIAG_DB__ = db;
        return db;
    }
    if (initError) {
        // 上次初始化失败，再试一次
        initError = null;
        initPromise = null;
    }
    if (!initPromise) {
        initPromise = initCloudBase().catch(err => {
            initError = err;
            initPromise = null;
            console.error('[cloudbase] initCloudBase failed:', err);
            throw err;
        });
    }
    await initPromise;
    if (!db) {
        throw new Error('[cloudbase] DB is null after init — check CloudBase SDK and env config');
    }
    // [DIAG] expose db on window after init too
    (window as any).__DIAG_DB__ = db;
    return db;
}

export function getDB(): any {
    if (!db) {
        throw new Error("CloudBase DB not initialized — call initCloudBase() first");
    }
    return db;
}

export function getApp(): any {
    if (!app) {
        throw new Error("CloudBase app not initialized — call initCloudBase() first");
    }
    return app;
}

/** 获取当前登录用户 UID */
export async function getCurrentUID(): Promise<string> {
    if (testUidProvider) return testUidProvider();
    try {
        const loginState = await getApp().auth({ persistence: 'local' }).getLoginState();
        if (!loginState?.user?.uid) {
            throw new Error('No authenticated user found');
        }
        return loginState.user.uid;
    } catch (err) {
        console.error('[cloudbase] getCurrentUID failed:', err);
        throw err;
    }
}

/** 确保匿名认证已登录，上传等操作前调用 */
export async function ensureAuthenticated(): Promise<void> {
    const app = getApp();
    const loginState = await app.auth({ persistence: 'local' }).getLoginState();
    if (!loginState?.user?.uid) {
        await app.auth({ persistence: 'local' }).anonymousAuthProvider().signIn();
    }
}

/**
 * 确保集合存在且匿名用户可写入。
 * CloudBase TDS 集合在某些环境下不会自动创建，或者安全规则拒绝匿名写入。
 * 调用 db.collection(name).add() 尝试写入一个诊断性文档，验证写权限。
 * 成功后立即删除该文档，避免脏数据。
 *
 * @returns true if the collection is writable, false otherwise
 */
export async function ensureCollection(collectionName: string): Promise<boolean> {
    try {
        const _db = await ensureDB();
        const col = _db.collection(collectionName);

        // 用 add 验证集合存在且可写
        const testDoc = {
            __collection_test__: true,
            createdAt: Date.now(),
        };
        const res = await col.add(testDoc);
        if (!res || typeof res.id !== 'string') {
            console.error(`[cloudbase-diag] ensureCollection(${collectionName}): add() returned no valid id — collection may not exist or write is blocked. Response:`, JSON.stringify(res));
            return false;
        }
        console.log(`[cloudbase-diag] ensureCollection(${collectionName}): write succeeded, id=${res.id}, cleaning up...`);

        // 立即删除测试文档
        try {
            await col.doc(res.id).remove();
            console.log(`[cloudbase-diag] ensureCollection(${collectionName}): cleanup ok`);
        } catch (cleanupErr) {
            console.warn(`[cloudbase-diag] ensureCollection(${collectionName}): cleanup failed (non-fatal), retrying in 500ms:`, cleanupErr);
            await new Promise(resolve => setTimeout(resolve, 500));
            try {
                await col.doc(res.id).remove();
                console.log(`[cloudbase-diag] ensureCollection(${collectionName}): cleanup ok on retry`);
            } catch (retryErr) {
                console.warn(`[cloudbase-diag] ensureCollection(${collectionName}): cleanup retry also failed (non-fatal):`, retryErr);
            }
        }

        return true;
    } catch (e) {
        console.error(`[cloudbase-diag] ensureCollection(${collectionName}): FAILED —`, e);
        if (e instanceof Error) {
            console.error(`[cloudbase-diag] error name="${e.name}" message="${e.message}"`);
        }
        return false;
    }
}
