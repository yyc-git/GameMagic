## 复审结论


**通过，无阻塞。** 首审 3 条建议均已正确落地，10 条通过结论在修复后仍成立；仅 1 处文档「只改一半」的 🟡 非阻塞项（E2E 回归命令列表漏 s7）。本轮模型 `wujie/deepseek-v4.1-flash-1017`，无截图/视觉分析。

## 首审逐条判定表

> 首审无阻塞项，实际可执行对象 = 3 条建议；另 10 条为「通过结论」复核。

### A. 首审 3 条建议

| # | 首审意见 | 三态 | 改法判定 | 证据 |
|---|---|---|---|---|
| S1 | s7 增加断行断言以独立证伪 `breaks:false` | 已闭合 | 正确 | `s7-markdown-strikethrough.json:17` 期望改为 `dels:1 paras:1 brs:1`；本轮 `node` 实测 marked：breaks:true 得 `<p><del>跨行<br>测试</del></p>`（1 br），breaks:false 得 0 br → s7 现真能独立判红 |
| S2 | `translateService.ts:384` JSDoc 失效 | 已闭合 | 正确 | `translateService.ts:384` 改为「原文，不再做换行规范化」，与删除 normalization 一致 |
| S3 | 预览空态由裸文本改 `<p>` | 已闭合 | 正确 | `useEditorPreview.tsx:28` 现为 `isEmpty ? <p>{...}</p> : <MarkdownView/>`，外层 `.markdown-content`（`:27`）保留，`p` 边长复原 |

### B. 首审 10 条通过结论复核

| # | 首审结论 | 三态 | 改法判定 | 证据（修复后仍成立） |
|---|---|---|---|---|
| 1 | config 必须模块级常量 | 已闭合（仍成立） | 不适用 | `MarkdownView.tsx:5` `const MARKDOWN_CONFIG={gfm:true,breaks:true}`，`:8` 传入；对象引用稳定 |
| 2 | 保存链无 `\n` 改写/旧名残留 | 已闭合（仍成立） | — | `PostNewPage.tsx:69,80,84`、`PostEditPage.tsx:127,132,163` 仅 `trim()`；本轮 `grep replace(/\n` 全 `src` = 0 命中 |
| 3 | `trim()` 边界风险属既有行为 | 已闭合（仍成立） | — | 同上，未新增风险；预览 `useEditorPreview.tsx:17` 仅判空，`:28` 喂原 `content` |
| 4 | 同类残留全仓扫描 | 已闭合（仍成立） | — | 本轮 grep：`src` 内 `XMarkdown` 仅 `MarkdownView.tsx:2,8`；`MarkdownView` 仅 `CommentItem:68`/`PostDetailPage:540`/`useEditorPreview:28` 三处 |
| 5 | 下游消费方不受损 | 仍成立 | 未涉及 | `forumService.ts:371` 未改（剥标记不剥 `\n`）；`PostCard.tsx:112`、`SearchResultCard.tsx:47` 纯文本 `<p>`，HTML 折叠换行 |
| 6 | html 分支未波及 | 仍成立 | 未涉及 | `PostDetailPage.tsx:534-540`、`CommentItem.tsx:60-68` 仍 `sanitizeHtml`，仅 markdown 分支换成 `MarkdownView` |
| 7 | 测试可证伪、非假绿 | 已闭合（增强） | 正确 | s1 `:17` `paras:1 brs:2`；s7 现 `brs:1` 独立证伪 breaks:false；integration 5/5 通过（真 XMarkdown） |
| 8 | 修复函数移入预览属可接受显示层 | 仍成立 | 未涉及 | `bilingual.ts:36-64` 只修全角/空格/URL，不碰 `\n` 与 `~~`；预览 scenario 5 通过 |
| 9 | 历史 `\n\n` 数据仍多段 | 仍成立 | 未涉及 | integration scenario 4（`第一段\n\n第二段`→2 段）通过，`breaks:true` 不改 `\n\n` 段界 |
| 10 | 无死引用/孤儿 import | 仍成立 | 未涉及 | 三处渲染点 import 已清；`repairTranslatedMarkdown` 仍被 `MarkdownView:3` 消费，`XMarkdown` 仍被 `MarkdownView:2` 消费 |

## 首审非问题类结论复核

- **本次不挡清单**：仍成立。无新增阻塞，3 条建议全部落地。
- **未验证项**：仍成立且范围收窄——TMT 译文换行仍离线不可测；本轮未跑 E2E（按硬性禁令），s7 的精确 `brs:1` 由「marked 同版本实测 + integration 真实 XMarkdown 渲染出 br」双重推得，非 E2E 字面。`@ant-design/x-markdown@2.10.0` deps=`marked ^16.2.1`，与根 `node_modules/marked` 同源。
- **泛化检查矩阵**（全仓 XMarkdown/换行改写）：仍成立。本轮 re-grep 全 `packages/forum/src`：`XMarkdown` 仅 `MarkdownView.tsx`，`replace(/\\n`=0。
- **性能判定**（config 模块常量避免 Parser 重建）：仍成立，`MarkdownView.tsx:5` 顶层常量。
- **测试质量判定**：成立且被加强。integration mock 仅 `forumService`/`translateService`/`localforage`（外部 I/O），页面组件与 `XMarkdown` 为真件；save→payload（scenario 1）与 payload→DOM（scenario 2-5）是两段真链，非只测中间态。

## 首审漏项

无功能性漏项。仅一处**修复自身描述类**遗漏（非首审判断错）：
1. `E2E-OPERATIONS.md:34-39` 标题为「回归门禁（general 全量）」，但新增表行 `:101` 的 s7 未加进该命令列表 → 文档「全量」与内容不符（🟡，只改一半·文档；批量入口 `run-regression.cjs` 按 `--scenarios-dir` 扫描目录会自动纳入 s7，故不影响实际回归）。

## 对象族核对表

> 本任务无「穿胸/鞋槽/queue」对象族（历史已知仅为另一任务模板，N/A）；等价分支族如下，逐族判能否命中统一渲染器：

| 分支族 | 入口 | 是否统一经 `MarkdownView`（breaks:true） |
|---|---|---|
| 详情正文 markdown | `PostDetailPage.tsx:540` | ✅ |
| 评论 markdown | `CommentItem.tsx:68` | ✅ |
| 编辑器预览 | `useEditorPreview.tsx:28`（非空） | ✅ |
| 详情 html | `PostDetailPage.tsx:537` `sanitizeHtml` | 不经渲染器，符合要求 |
| 评论 html | `CommentItem.tsx:64` `sanitizeHtml` | 不经渲染器，符合要求 |
| 发帖保存链 | `PostNewPage.tsx:69/84` 原文 trim | 无注入，落库单 `\n` |
| 编辑保存链 | `PostEditPage.tsx:127/163` 原文 trim | 无注入，落库单 `\n` |
| 卡片/搜索预览 | `PostCard.tsx:112`、`SearchResultCard.tsx:47` | contentPreview 纯文本，不属 markdown 族 |

每族均能解析到统一渲染器或等价安全路径，无「分支失效」。

## 问题清单

- 🐛 无
- 🔴 无
- 🟡 `E2E-OPERATIONS.md:34-39`「general 全量」命令列漏 s7（`:101` 已加表行），文档不一致。
- 🟢 `CommentItem` 的 markdown 分支无专属换行断言（仅经统一渲染器间接覆盖）；`PostNewPage` 保存链仅 E2E s1 覆盖、无快测（与 `PostEditPage` 同构）。
- 🟢 `s7` 的 `description`（`:3`）未提「1 个 `<br>`」，与 `:17` 断言 `brs:1` 略不同步（不影响判红）。
- 🟢 历史帖 `\n\n` 不回填（首审已接受）。

## 假绿 / opposite-regression 专项

- **新假绿**：无。integration 只 mock 外部 I/O，`MarkdownView`/`XMarkdown` 及页面组件均为生产真件；断言打在真实 DOM（`paragraphsIn`/`querySelector('del')`/`br`），非复刻件。s7 由 `brs:1` 真证伪 `breaks:false`。
- **opposite-regression**：无。虽彻底删除 `\n→\n\n` 注入，但「作者手打空行→2 段」有 scenario 4 守护（真渲染 2 段通过），`\n\n` 段界未丢；不存在「去掉 A 后 B 无回退链」——`breaks:true` 对单 `\n` 与 `\n\n` 分别给出 br 与段界，两态均有测试。

## 每条结论怎么验证的

- 建议 S1/S7：`node -e` 用根 `marked`（x-markdown 依赖同源 v16）对 s1/s7 内容分别跑 breaks:true/false，比对 `paras`/`brs` 计数。
- 建议 S2/S3：read `translateService.ts:384`、`useEditorPreview.tsx:27-28`。
- 结论 2/4：`grep` 全 `src` 的 `XMarkdown`、`replace(/\\n`、`MarkdownView`、`normalizedContent`。
- 结论 5/6：read `forumService.ts:371`、`PostCard.tsx:112`、`SearchResultCard.tsx:47`、`PostDetailPage.tsx:534-540`、`CommentItem.tsx:60-68`。
- 结论 7/9（不跑 E2E）：`npx tsc --noEmit` → `TSC_EXIT=0`；`npx jest --config jest.cucumber.json --testMatch "**/forum-markdown-newline.steps.tsx"` → `Tests: 5 passed, 5 total`（含 scenario 4 的 2 段、scenario 5 的 1 段）。
- 结论 8：read `bilingual.ts:36-64` 确认不改 `\n`/`~~`。
- 文档 🟡：read `E2E-OPERATIONS.md:25-42` 与 `:91-101`；`run-regression.cjs` 走 `--scenarios-dir` 自动扫描。
