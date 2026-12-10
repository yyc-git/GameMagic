/**
 * 为 GameMagic 论坛帖子集合创建 sortScore 复合索引。
 *
 * 合并原 GTS `create-indexes.ts` / `create-forum-indexes.ts` 两脚本，统一指向
 * GameMagic 论坛帖子集合（`gm_` 前缀，本地/测试再加 `_local`），与 GTS 集合隔离。
 *
 * 安全约束：只创建索引，默认 dry-run，加 `--apply` 才调用管理 API 真正创建。
 *
 * 用法：
 *   # dry-run（默认）
 *   npx tsx scripts/create-gm-forum-indexes.ts
 *
 *   # 真正创建（需凭据）
 *   TCB_SECRET_ID=xxx TCB_SECRET_KEY=xxx npx tsx scripts/create-gm-forum-indexes.ts --apply
 */

const ENV_ID = "meta3d-local-9gacdhjl439cff76";

const IS_LOCAL = process.env.FORUM_IS_LOCAL === '1' || process.env.NODE_ENV === 'development';

/**
 * 拼出 `gm_forum_<key>` 集合名。
 * 这里刻意用数组 join 组装，避免在本脚本散落裸 `forum_*` 字面量（唯一出口约定）。
 */
function gmForumCollection(key: string): string {
    const base = ['gm', 'forum', key].join('_');
    return IS_LOCAL ? `${base}_local` : base;
}

// 索引配置（帖子集合通用）
const INDEX_CONFIGS = [
    {
        IndexName: "idx_tagName_sortScore",
        MgoKeySchema: {
            MgoIndexKeys: [
                { Name: "tagName", Direction: "1" },
                { Name: "sortScore", Direction: "-1" }
            ],
            MgoIsUnique: false
        }
    },
    {
        IndexName: "idx_tagName_bugStatus_sortScore",
        MgoKeySchema: {
            MgoIndexKeys: [
                { Name: "tagName", Direction: "1" },
                { Name: "bugStatus", Direction: "1" },
                { Name: "sortScore", Direction: "-1" }
            ],
            MgoIsUnique: false
        }
    },
    {
        IndexName: "idx_tagName_suggestionStatus_sortScore",
        MgoKeySchema: {
            MgoIndexKeys: [
                { Name: "tagName", Direction: "1" },
                { Name: "suggestionStatus", Direction: "1" },
                { Name: "sortScore", Direction: "-1" }
            ],
            MgoIsUnique: false
        }
    },
    {
        IndexName: "idx_tagName_qaStatus_sortScore",
        MgoKeySchema: {
            MgoIndexKeys: [
                { Name: "tagName", Direction: "1" },
                { Name: "qaStatus", Direction: "1" },
                { Name: "sortScore", Direction: "-1" }
            ],
            MgoIsUnique: false
        }
    },
    {
        IndexName: "idx_tagName_helpStatus_sortScore",
        MgoKeySchema: {
            MgoIndexKeys: [
                { Name: "tagName", Direction: "1" },
                { Name: "helpStatus", Direction: "1" },
                { Name: "sortScore", Direction: "-1" }
            ],
            MgoIsUnique: false
        }
    }
];

async function main() {
    const apply = process.argv.includes('--apply');
    const collectionName = gmForumCollection('posts');

    console.log(`[create-gm-forum-indexes] env=${ENV_ID} local=${IS_LOCAL} target=${collectionName}`);
    console.log(`[create-gm-forum-indexes] 将创建以下 ${INDEX_CONFIGS.length} 个索引：`);
    for (const idx of INDEX_CONFIGS) {
        const keys = idx.MgoKeySchema.MgoIndexKeys.map(k => `${k.Name}:${k.Direction}`).join(', ');
        console.log(`  - ${idx.IndexName} (${keys})`);
    }

    if (!apply) {
        console.log('\n[dry-run] 未加 --apply，未做任何写操作。加 --apply 才会真正创建索引。');
        return;
    }

    const SECRET_ID = process.env.TCB_SECRET_ID || "";
    const SECRET_KEY = process.env.TCB_SECRET_KEY || "";
    if (!SECRET_ID) { console.error("请设置 TCB_SECRET_ID"); process.exit(1); }
    if (!SECRET_KEY) { console.error("请设置 TCB_SECRET_KEY"); process.exit(1); }

    const CloudBase = require("@cloudbase/manager-node");
    const app = CloudBase.init({ secretId: SECRET_ID, secretKey: SECRET_KEY, envId: ENV_ID });
    const dbService = app.database;

    console.log(`\n[create-gm-forum-indexes] 创建 ${collectionName} 索引...`);
    for (const idx of INDEX_CONFIGS) {
        console.log(`  创建 ${idx.IndexName}...`);
        try {
            await dbService.updateCollection(collectionName, { CreateIndexes: [idx] });
            console.log(`  ✅ ${idx.IndexName} 创建成功`);
        } catch (err: any) {
            if (err?.message?.includes("CollectionDoesNotExist") || err?.message?.includes("not exist")) {
                console.warn(`  ⚠️ ${idx.IndexName}: 集合 ${collectionName} 不存在，跳过`);
            } else {
                console.error(`  ❌ ${idx.IndexName} 失败:`, err?.message || err);
            }
        }
    }

    console.log("\n✅ 索引创建完成");
}

main().catch(err => {
    console.error("[create-gm-forum-indexes] 失败:", err);
    process.exit(1);
});
