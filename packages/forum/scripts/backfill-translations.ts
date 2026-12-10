/**
 * 存量帖子/评论英文翻译回填脚本。
 *
 * 背景：`gm-forum-translate` 上线后，新帖/新评论写时自动生成 titleEn/contentEn，
 * 但修复前产生的存量数据没有英文字段，切 EN 看不到英文。本脚本只补空字段。
 *
 * 安全约束：
 *   - 只补空的 titleEn / contentEn，已有非空英文字段一律不覆盖；
 *   - 只对 `doc(id).update({ titleEn })` / `{ contentEn }` 单字段写，禁止整体覆盖文档；
 *   - 源文本为空/纯空白跳过，不调翻译；英文原帖（contentLang === 'en'）跳过；
 *   - 默认 dry-run，只读扫描 + 统计 + 前 5 条样例，零网络写；加 `--apply` 才写库；
 *   - 失败（翻译空返回/异常，重试 1 次后仍失败）不写库，计入 failed。
 *
 * 用法：
 *   # dry-run（默认，需凭据做只读扫描）
 *   FORUM_IS_LOCAL=1 TCB_SECRET_ID=xxx TCB_SECRET_KEY=xxx npx tsx scripts/backfill-translations.ts
 *
 *   # 真正回填
 *   FORUM_IS_LOCAL=1 TCB_SECRET_ID=xxx TCB_SECRET_KEY=xxx npx tsx scripts/backfill-translations.ts --apply
 */

const ENV_ID = "meta3d-local-9gacdhjl439cff76";

const IS_LOCAL = process.env.FORUM_IS_LOCAL === '1' || process.env.NODE_ENV === 'development';

/**
 * 与 `src/api/config.ts` 的 getCollectionName 同口径（脚本内独立实现，不 import src）。
 * 逻辑名 `forum_*` → `gm_forum_*`，本地再加 `_local`。
 */
function getCollectionName(baseName: string): string {
    const prefixed = baseName.startsWith('forum_') ? `gm_${baseName}` : baseName;
    return IS_LOCAL ? `${prefixed}_local` : prefixed;
}

const PAGE_SIZE = 100;
/** 每 2 次翻译之间至少间隔 300ms（这里按每次调用前保证 300ms，更保守）。 */
const TRANSLATE_INTERVAL_MS = 300;
const TRANSLATE_FN = 'gm-forum-translate';

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** En 字段是否为空（缺失 / null / 空字符串 / 纯空白）。非字符串且已定义视为已存在，绝不覆盖。 */
function isFieldEmpty(value: any): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === 'string') return value.trim().length === 0;
    return false;
}

/** 源文本是否为空/纯空白。 */
function isBlankText(value: any): boolean {
    return typeof value !== 'string' || value.trim().length === 0;
}

/** 样例里的短预览。 */
function preview(value: any): string {
    return String(value === undefined || value === null ? '' : value)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 30);
}

interface TranslateOutcome {
    text?: string;
    skipped?: boolean;
    error?: string;
}

async function main(): Promise<void> {
    const apply = process.argv.includes('--apply');
    const postsName = getCollectionName('forum_posts');
    const commentsName = getCollectionName('forum_comments');

    console.log(`[backfill-translations] env=${ENV_ID} local=${IS_LOCAL} mode=${apply ? 'apply' : 'dry-run'}`);
    console.log(`[backfill-translations] posts=${postsName} comments=${commentsName}`);
    if (!apply) {
        console.log('[dry-run] 默认模式：只读扫描，不调用翻译、不写库。加 --apply 才真正回填。');
    }

    const SECRET_ID = process.env.TCB_SECRET_ID || '';
    const SECRET_KEY = process.env.TCB_SECRET_KEY || '';
    if (!SECRET_ID) { console.error('请设置 TCB_SECRET_ID'); process.exit(1); }
    if (!SECRET_KEY) { console.error('请设置 TCB_SECRET_KEY'); process.exit(1); }

    const cloudbase = require('@cloudbase/node-sdk');
    const app = cloudbase.init({ env: ENV_ID, secretId: SECRET_ID, secretKey: SECRET_KEY });
    const db = app.database();

    const stats = {
        posts: 0,
        comments: 0,
        titlePending: 0,
        contentPending: 0,
        success: 0,
        skipEn: 0,
        skipEmpty: 0,
        failed: 0,
    };
    const samples: string[] = [];
    const failures: Array<{ id: string; field: string; error: string }> = [];

    function addSample(line: string): void {
        if (samples.length < 5) samples.push(line);
    }

    let lastTranslateAt = 0;
    async function throttle(): Promise<void> {
        if (lastTranslateAt > 0) {
            const wait = TRANSLATE_INTERVAL_MS - (Date.now() - lastTranslateAt);
            if (wait > 0) await sleep(wait);
        }
        lastTranslateAt = Date.now();
    }

    /** 单字段翻译，失败重试 1 次。 */
    async function translateWithRetry(text: string): Promise<TranslateOutcome> {
        let lastError = '';
        for (let attempt = 0; attempt < 2; attempt++) {
            await throttle();
            try {
                const res = await app.callFunction({
                    name: TRANSLATE_FN,
                    data: { text, source: 'zh', target: 'en' },
                });
                const result = res && res.result;
                if (result && result.skipped === 'no_text') {
                    return { skipped: true };
                }
                if (result && typeof result.translatedText === 'string' && result.translatedText.trim().length > 0) {
                    return { text: result.translatedText };
                }
                if (result && typeof result.error === 'string') {
                    lastError = result.error;
                } else {
                    lastError = 'Unexpected translate response: ' + JSON.stringify(result);
                }
            } catch (err: any) {
                lastError = err && err.message ? err.message : String(err);
            }
        }
        return { error: lastError || 'unknown error' };
    }

    /** 分页扫描全量文档（orderBy createdAt asc + skip，每页 100）。 */
    async function scanCollection(name: string, handler: (doc: any) => Promise<void>): Promise<void> {
        let offset = 0;
        while (true) {
            const res = await db.collection(name).orderBy('createdAt', 'asc').skip(offset).limit(PAGE_SIZE).get();
            const rows = res && res.data ? res.data : [];
            if (rows.length === 0) break;
            for (const row of rows) {
                await handler(row);
            }
            offset += rows.length;
            if (rows.length < PAGE_SIZE) break;
        }
    }

    /** 应用一批单字段更新（只写指定英文字段，绝不整体覆盖）。 */
    async function applyUpdates(
        collectionName: string,
        id: string,
        updates: Record<string, string>,
    ): Promise<void> {
        const fields = Object.keys(updates);
        if (fields.length === 0) return;
        try {
            await db.collection(collectionName).doc(id).update(updates);
            stats.success += fields.length;
        } catch (err: any) {
            const message = err && err.message ? err.message : String(err);
            for (const field of fields) {
                stats.failed++;
                failures.push({ id, field, error: message });
            }
        }
    }

    // ===== 帖子 =====
    await scanCollection(postsName, async (doc) => {
        stats.posts++;
        const id = String(doc._id);

        if (doc.contentLang === 'en') {
            stats.skipEn++;
            return;
        }

        const needTitle = isFieldEmpty(doc.titleEn) && !isBlankText(doc.title);
        const needContent = isFieldEmpty(doc.contentEn) && !isBlankText(doc.content);

        // 空 En 字段但源文本为空 → 跳过，不调翻译
        if (isFieldEmpty(doc.titleEn) && isBlankText(doc.title)) stats.skipEmpty++;
        if (isFieldEmpty(doc.contentEn) && isBlankText(doc.content)) stats.skipEmpty++;

        if (needTitle) stats.titlePending++;
        if (needContent) stats.contentPending++;

        if (needTitle || needContent) {
            const fields: string[] = [];
            if (needTitle) fields.push('titleEn');
            if (needContent) fields.push('contentEn');
            addSample(`[post] ${preview(doc.title) || id} → 待补 ${fields.join(', ')}`);
        }

        if (!apply || (!needTitle && !needContent)) return;

        const updates: Record<string, string> = {};
        if (needTitle) {
            const outcome = await translateWithRetry(doc.title);
            if (outcome.text !== undefined) updates.titleEn = outcome.text;
            else if (outcome.skipped) stats.skipEmpty++;
            else {
                stats.failed++;
                failures.push({ id, field: 'titleEn', error: outcome.error || 'empty translation' });
            }
        }
        if (needContent) {
            const outcome = await translateWithRetry(doc.content);
            if (outcome.text !== undefined) updates.contentEn = outcome.text;
            else if (outcome.skipped) stats.skipEmpty++;
            else {
                stats.failed++;
                failures.push({ id, field: 'contentEn', error: outcome.error || 'empty translation' });
            }
        }

        await applyUpdates(postsName, id, updates);
    });

    // ===== 评论 =====
    await scanCollection(commentsName, async (doc) => {
        stats.comments++;
        const id = String(doc._id);

        if (doc.contentLang === 'en') {
            stats.skipEn++;
            return;
        }

        const needContent = isFieldEmpty(doc.contentEn) && !isBlankText(doc.content);
        if (isFieldEmpty(doc.contentEn) && isBlankText(doc.content)) stats.skipEmpty++;

        if (needContent) stats.contentPending++;

        if (needContent) {
            addSample(`[comment] ${preview(doc.content) || id} → 待补 contentEn`);
        }

        if (!apply || !needContent) return;

        const updates: Record<string, string> = {};
        const outcome = await translateWithRetry(doc.content);
        if (outcome.text !== undefined) updates.contentEn = outcome.text;
        else if (outcome.skipped) stats.skipEmpty++;
        else {
            stats.failed++;
            failures.push({ id, field: 'contentEn', error: outcome.error || 'empty translation' });
        }

        await applyUpdates(commentsName, id, updates);
    });

    if (samples.length > 0) {
        console.log('\n[backfill-translations] 待补样例（前 5 条）：');
        for (const line of samples) console.log('  ' + line);
    }

    const pending = stats.titlePending + stats.contentPending;
    const skipped = stats.skipEn + stats.skipEmpty;
    console.log('\n[backfill-translations] ' + [
        `扫描帖子 ${stats.posts} / 评论 ${stats.comments}`,
        `待补 ${pending}（titleEn ${stats.titlePending} + contentEn ${stats.contentPending}）`,
        `成功 ${stats.success}`,
        `跳过 ${skipped}（en ${stats.skipEn}/空文本 ${stats.skipEmpty}）`,
        `失败 ${stats.failed}`,
    ].join(' ｜ '));

    if (!apply) {
        console.log('[dry-run] 未调用翻译、未写库。加 --apply 才真正回填。');
        process.exit(0);
    }

    if (stats.failed > 0) {
        console.error('\n[backfill-translations] 失败明细：');
        for (const f of failures) {
            console.error(`  - ${f.id} ${f.field}: ${f.error}`);
        }
        process.exit(1);
    }

    console.log('\n[backfill-translations] 完成 ✅');
    process.exit(0);
}

main().catch((err) => {
    console.error('[backfill-translations] 失败:', err);
    process.exit(1);
});
