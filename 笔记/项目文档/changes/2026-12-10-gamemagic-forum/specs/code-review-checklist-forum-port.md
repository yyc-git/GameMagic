# C1 首审清单 —— GameMagic 论坛移植（2026-12-10）

> 来源：`.tmp/c1-review-gm-forum.md`（首审报告，199 行 / 15.6KB）。本清单逐条对应，**一条不落**。
> 总数：🔴 1 ｜ 🟡 5 ｜ 🟢 3 ｜ 本次不挡 4 ｜ 📋 5。

## 🔴 阻塞（1）

| 编号 | 问题 | file:line | 处置 |
|---|---|---|---|
| 🔴-1 | `scripts/` 全量移植了 solution §1.5 明列 **X（不移植）** 的 GTS 脚本，多个直接写裸 `forum_*`：`cleanup-test-posts.ts:5` 对裸 `forum_posts` 执行 `.doc().remove()`（在共享 env 跑 = 删 GTS 论坛帖）、`setup-db.ts:33-41` 建 7 个裸集合、`create-indexes.ts:81` 裸名、`deadNotifications.cjs:53-54` 裸名 | `packages/forum/scripts/*` | 按 §1.5 执行：删 X 清单；`setup-db.ts`→`create-gm-collections.ts`（`gm_forum_*`）；`create-indexes.ts`/`create-forum-indexes.ts`→`create-gm-forum-indexes.ts` |

## 🟡 应修（5）

| 编号 | 问题 | 处置 |
|---|---|---|
| 🟡-1 | specs 契约有场景无对应可执行测试；**D10（首登 upsert `role=admin`）被 `mockResolvedValue(undefined)` 隐藏**（`forum-admin-login.steps.tsx:32`）；03 缺 3 场景；01/02/04/05 缺独立套件 | 不 mock `ensureAdminUser`，补真实 upsert 断言；补「Header 不渲染注册按钮」「authSlice 不导出 registerUser/checkUsernameAvailability」；补 02「与 GTS `forum_*` 零交集」；补 04（评论落 `gm_forum_comments_local` + 空帖列表 0）；补 05（云函数不可用时逐条降级仍标已读） |
| 🟡-2 | 文档写 `yarn e2e:forum`，`packages/forum/package.json` 无此脚本 | 加脚本 `e2e:forum`（指向 `test/e2e/e2e-runner.cjs`），保持文档为真值 |
| 🟡-3 | 死代码 `test/utils/legacy-check.ts`（0 import，且含伪造注释 `// test-change: C1 审核 B-12…` 指向不存在的套件）；`scripts/fix-apostrophe.js`/`fix-moderation.js`/`fix-quotes.js` 硬编码写 `D:/Github/GTS-Play/...`；`generate-prerender.js:94` 默认「巨大娘」；`verify-entry-redirect.mjs:23` 硬编码 `gts-play.cn` | 删死代码；X 脚本随 🔴-1 删（含上述 4 个） |
| 🟡-4 | 测试大量 `as any`/`Record<string,any>`：`forum-priority.steps.tsx`(12)、`notification.steps.ts`(10)、`forum-priority-sort`(8)、`post-read-status`(2) | 能推断具体类型的逐个收窄；确实无法表达的改 `as unknown as T` + 一行理由注释；收尾逐条列「已改 N / 保留 M + 理由」 |
| 🟡-5 | cucumber 报 `A worker process has failed to exit gracefully`（open handles） | `--detectOpenHandles` 定位未清理 timer/句柄并补 teardown；**禁止**用 `--forceExit` 掩盖 |

## 🟢 提示（3）

| 编号 | 问题 | 处置 |
|---|---|---|
| 🟢-1 | `translateService.ts:137,302` 仍写旧函数名 `'forum-translate'`；`searchService.ts:2,40` 注释/错误串仍写 `forum-search` | 改为 `gm-forum-translate`（未移植，注明）/ `gm-forum-search`，与真实函数名一致 |
| 🟢-2 | `cloudfunctions/gm-forum-notifications/index.js:27` 注释写 `FORUM_DB_ENV`，实际是 `GM_FORUM_DB_ENV` | 修注释 |
| 🟢-3 | `forumService.ts:300-312` 保留 12 处 `[DIAG:…]` console.log | 全部删除（交付前清探针） |

## 本次不挡（4，需在交付报告逐条写豁免/处置）

| 项 | 处置 |
|---|---|
| `getAllTags` 每标签一次 count（N+1，`forumService.ts:183-211`） | **豁免**：原样移植的存量查询形态；改它会变更 tag 计数口径并需新 BDD，超出「移植保真」范围 → 记 backlog |
| `doNotify` catch 吞异常（best-effort） | **豁免**：通知失败不得阻塞发帖是既有产品语义 |
| 测试类型风格（与 🟡-4 同源） | 已在 🟡-4 处置 |
| `translateService` 旧名残留在死分支 | 已在 🟢-1 处置 |

## 📋 其它（5，bot 侧处置）

| 项 | 处置 |
|---|---|
| commit 只含 `.gitignore`+`packages/forum`，`package.json`/`yarn.lock` staged 未提交 | **bot** 收口时并入同一 commit（G16） |
| GTS-Play 有 3 个编排/台账文件被改（`scripts/bug-autofix/deploy.cjs`、task README、issue md） | 非本任务改动（并发会话/台账），不处置 |
| D7 残留风险实测：dist 含盐/hash（预期）、无明文 | 记入交付报告风险段 |
| 性能量化：PBKDF2 210000 ≈ 99ms、`getCollectionName` 仅加载期 9 次 | 记入交付报告 |
| 内存：M8 无新增按名写入；`pendingRequests` 有配对 delete | 记入交付报告 |
