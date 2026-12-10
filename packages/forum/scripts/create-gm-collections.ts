/**
 * 创建 GameMagic 论坛所需的 9 个 `gm_forum_*` 集合。
 *
 * 与 GTS 共用同一个 CloudBase env：逻辑名沿用 `forum_*`，统一加 `gm_` 前缀隔离，
 * 本地/测试再加 `_local` 后缀（与 `src/api/config.ts` 的 getCollectionName 口径一致）。
 *
 * 安全约束：
 *   - 只创建集合（幂等），绝不删除 / 清空任何集合或文档；
 *   - 建完集合必须设 ACL，否则匿名用户跨会话读不到数据且不报错；
 *   - 默认 dry-run，仅打印将要创建的集合名；加 `--apply` 才真正写库。
 *
 * 用法：
 *   # dry-run（默认，不连库）
 *   npx tsx scripts/create-gm-collections.ts
 *
 *   # 真正创建（需凭据）
 *   TCB_SECRET_ID=xxx TCB_SECRET_KEY=xxx npx tsx scripts/create-gm-collections.ts --apply
 *
 *   # 本地 _local 集合
 *   FORUM_IS_LOCAL=1 TCB_SECRET_ID=xxx TCB_SECRET_KEY=xxx npx tsx scripts/create-gm-collections.ts --apply
 */

const ENV_ID = "meta3d-local-9gacdhjl439cff76";

// 逻辑名（GTS 口径）：唯一出口统一加 gm_ 前缀，与 GTS 的 forum_* 隔离。
const LOGICAL_COLLECTIONS = [
    'forum_users',
    'forum_tags',
    'forum_posts',
    'forum_comments',
    'forum_search_index',
    'forum_images',
    'forum_likes',
    'forum_notifications',
    'forum_subscriptions',
];

const IS_LOCAL = process.env.FORUM_IS_LOCAL === '1' || process.env.NODE_ENV === 'development';

function getCollectionName(baseName: string): string {
    const prefixed = baseName.startsWith('forum_') ? `gm_${baseName}` : baseName;
    return IS_LOCAL ? `${prefixed}_local` : prefixed;
}

const ACL_RULE = '{"read": true, "write": true}';

/**
 * 为集合设置安全规则并回读验证。
 *
 * 新建集合默认 AclTag=PRIVATE（仅创建者可读写），匿名用户跨会话会读不到
 * 别人写的数据且不报错，所以建完必须显式设为 CUSTOM + read/write 全开。
 */
async function ensureCollectionAcl(names: string[], secretId: string, secretKey: string): Promise<void> {
    const CB = require("@cloudbase/manager-node");
    const { CloudService } = require("@cloudbase/manager-node/lib/utils");
    const app = new CB({ secretId, secretKey, envId: ENV_ID });
    const cloudService = new CloudService(app.database.environment.cloudBaseContext, 'tcb', '2018-06-08');

    console.log("\n[create-gm-collections] === 设置安全规则 ===");
    let failed = false;
    for (const name of names) {
        try {
            await cloudService.request('ModifySafeRule', {
                EnvId: ENV_ID,
                CollectionName: name,
                AclTag: 'CUSTOM',
                Rule: ACL_RULE,
            });

            const acl = await cloudService.request('DescribeDatabaseACL', {
                EnvId: ENV_ID,
                CollectionName: name,
            });
            const actualTag = acl?.AclTag ?? acl?.Data?.AclTag;
            const actualRule = acl?.Rule ?? acl?.Data?.Rule;
            const ruleStr = typeof actualRule === 'string' ? actualRule : JSON.stringify(actualRule);
            const ok = actualTag === 'CUSTOM'
                && /"read"\s*:\s*true/.test(ruleStr)
                && /"write"\s*:\s*true/.test(ruleStr);

            if (ok) {
                console.log(`  ✓ ACL 已生效 (CUSTOM / read+write true) - ${name}`);
            } else {
                console.error(`  ✗ ${name} ACL 未生效: ${JSON.stringify({ AclTag: actualTag, Rule: actualRule })}`);
                failed = true;
            }
        } catch (err: any) {
            console.error(`  ✗ ${name} ACL 未生效: ${err?.message || err}`);
            failed = true;
        }
    }

    if (failed) process.exit(1);
}

const PRESET_TAGS = [
    { name: "公告", color: "#e06c75", description: "官方公告", sortOrder: 0, postCount: 0 },
    { name: "资源", color: "#1890ff", description: "资源分享", sortOrder: 0, postCount: 0 },
    { name: "讨论", color: "#61afef", description: "游戏讨论", sortOrder: 1, postCount: 0 },
    { name: "攻略", color: "#98c379", description: "攻略分享", sortOrder: 2, postCount: 0 },
    { name: "展示", color: "#c678dd", description: "作品展示", sortOrder: 3, postCount: 0 },
    { name: "建议", color: "#d19a66", description: "功能建议", sortOrder: 4, postCount: 0 },
    { name: "bug", color: "#be5046", description: "Bug 报告", sortOrder: 5, postCount: 0 },
    { name: "问答", color: "#56b6c2", description: "提问回答", sortOrder: 6, postCount: 0 },
    { name: "求助", color: "#eb2f96", description: "求助反馈", sortOrder: 7, postCount: 0 },
];

async function main() {
    const apply = process.argv.includes('--apply');
    const names = LOGICAL_COLLECTIONS.map(getCollectionName);

    console.log(`[create-gm-collections] env=${ENV_ID} local=${IS_LOCAL}`);
    console.log(`[create-gm-collections] 将确保以下 ${names.length} 个集合存在：`);
    for (const name of names) {
        console.log('  - ' + name);
    }

    if (!apply) {
        console.log(`\n[dry-run] 将设置的安全规则：${ACL_RULE}（不发送请求）`);
        console.log('[dry-run] 未加 --apply，未做任何写操作。加 --apply 才会真正创建。');
        return;
    }

    const SECRET_ID = process.env.TCB_SECRET_ID || "";
    if (!SECRET_ID) { console.error("请设置 TCB_SECRET_ID"); process.exit(1); }
    const SECRET_KEY = process.env.TCB_SECRET_KEY || "";
    if (!SECRET_KEY) { console.error("请设置 TCB_SECRET_KEY"); process.exit(1); }

    const cloudbase = require("@cloudbase/node-sdk");
    const app = cloudbase.init({ env: ENV_ID, secretId: SECRET_ID, secretKey: SECRET_KEY });
    const db = app.database();

    console.log("\n[create-gm-collections] === 创建集合 ===");
    for (const name of names) {
        try {
            await db.collection(name).limit(1).get();
            console.log(`  ✓ ${name} 已存在 (skip)`);
        } catch (err: any) {
            const msg = err?.message || err?.toString() || "";
            if (msg.includes("collection not exist") || msg.includes("not exist")) {
                try {
                    await db.createCollection(name);
                    console.log(`  ✓ ${name} 已创建`);
                } catch (e2: any) {
                    console.error(`  ✗ ${name} 创建失败:`, e2?.message || e2);
                }
            } else {
                console.log(`  ✓ ${name} 已存在 (skip)`);
            }
        }
    }

    await ensureCollectionAcl(names, SECRET_ID, SECRET_KEY);

    const tagsCollection = getCollectionName('forum_tags');
    console.log("\n[create-gm-collections] === 初始化预设标签 ===");
    for (const tag of PRESET_TAGS) {
        try {
            const existing = await db.collection(tagsCollection).where({ name: tag.name }).get();
            if (existing.data.length > 0) {
                console.log(`  ✓ 标签 "${tag.name}" 已存在 (skip)`);
            } else {
                await db.collection(tagsCollection).add(tag);
                console.log(`  ✓ 标签 "${tag.name}" 已创建`);
            }
        } catch (err: any) {
            console.error(`  ✗ 标签 "${tag.name}" 初始化失败:`, err?.message || err);
        }
    }

    console.log("\n[create-gm-collections] 完成 ✅");
    process.exit(0);
}

main().catch((err) => {
    console.error("[create-gm-collections] 失败:", err);
    process.exit(1);
});
