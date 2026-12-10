/**
 * __IS_LOCAL__ 由 webpack DefinePlugin 在编译时注入。
 * 本地开发（NODE_ENV=development）→ true
 * 生产构建（NODE_ENV=production）→ false
 */
declare const __IS_LOCAL__: boolean | undefined;

/**
 * Forum 共享配置常量
 */
export const ENV_ID = "meta3d-local-9gacdhjl439cff76";

/**
 * 当前是否为本地开发环境
 */
/**
 * 是否处于测试运行环境。
 * jest 会为每个 worker 注入 JEST_WORKER_ID；显式 NODE_ENV=test 也算。
 */
function isTestEnv(): boolean {
    return typeof process !== 'undefined'
        && !!process.env
        && (process.env.JEST_WORKER_ID !== undefined || process.env.NODE_ENV === 'test');
}

/**
 * 当前是否为本地开发环境。
 * 测试环境恒为 true —— 杜绝 jest 下 __IS_LOCAL__ undefined 导致写生产集合。
 */
export const IS_LOCAL_ENV: boolean = isTestEnv()
    ? true
    : (typeof __IS_LOCAL__ !== 'undefined' ? __IS_LOCAL__ : false);

/**
 * 根据环境返回集合名。本地开发时加 `_local` 后缀以隔离数据。
 * 唯一出口熔断：测试环境解析出生产集合名时直接 throw。
 * @param baseName 基础集合名（如 'forum_users'）
 * @returns 实际集合名
 */
export interface CollectionResolveOptions {
    /** 覆盖「是否本地环境」判定（测试注入位；生产不传） */
    isLocal?: boolean;
    /** 覆盖「是否测试环境」判定（测试注入位；生产不传） */
    testEnv?: boolean;
}

export function getCollectionName(baseName: string, options: CollectionResolveOptions = {}): string {
    // GameMagic 论坛与 GTS 共用一个 CloudBase env：逻辑名统一加 gm_ 前缀隔离。
    // 只在此处做前缀映射，业务文件仍只传 'forum_*' 逻辑名，禁止散落 'gm_forum_*' 字面量。
    const prefixed = baseName.startsWith('forum_') ? `gm_${baseName}` : baseName;
    const isLocal = options.isLocal ?? IS_LOCAL_ENV;
    const testEnv = options.testEnv ?? isTestEnv();
    const name = isLocal ? `${prefixed}_local` : prefixed;
    if (testEnv && !name.endsWith('_local')) {
        throw new Error('[cloudbase] 测试环境禁止使用生产集合: ' + name);
    }
    return name;
}

/**
 * 论坛部署路径（也用于拼接分享链接）。
 * 生产托管在 CloudBase hosting 的 /gm_forum/ 直连地址下：
 * https://meta3d-local-9gacdhjl439cff76-1302358347.tcloudbaseapp.com/gm_forum/
 * 分享链接形如 <origin>/gm_forum/#/post/<postId>?language=<lang>。
 */
export const BASE_PATH = '/gm_forum';
