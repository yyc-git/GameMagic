# C1 首审（只读）报告 — 论坛 Markdown 换行 / 删除线修复

> 审核方式：纯只读（未改代码、未跑任何 git 写操作、未改测试/断言）。
> 模型：`wujie/deepseek-v4.1-flash-1017`（Hermes 主模型）；**本轮未做截图/视觉分析**（全部为源码与命令推断）。
> 工作目录：`D:/Github/GameMagic`，分支 `main`，改动仅在工作区。

## 结论

**通过。无阻塞项。** 仅附 2 条非阻塞建议（🟡/📋 性质，不影响合入）：
1. `s7` 单独不能证伪 `breaks:false`（`del` 在软换行下仍会生成），但 `s1` 的 `brs:2` 已覆盖该回归，属覆盖冗余问题而非漏洞。
2. `translateService.ts:384` 的 JSDoc「需已按页面要求规范化处理」已随本次删除规范化而失效，建议改注释（不涉及逻辑）。

## 逐条判定

| # | 审核项 | 判定 | 证据 file:line 或命令输出 |
|---|---|---|---|
| 1 | `MarkdownView` config 必须模块级常量 | 🟢 通过 | `MarkdownView.tsx:5` `const MARKDOWN_CONFIG = { gfm: true, breaks: true };`（模块顶层）；`MarkdownView.tsx:8` `config={MARKDOWN_CONFIG}`。下游 `node_modules/@ant-design/x-markdown/es/XMarkdown/index.js:78-86` `new Parser({markedConfig: config,...}), [config,...]` 依赖引用稳定；`core/Parser.js:58` `this.markdownInstance.use(options.markedConfig || {})`。未在 render 内建对象。 |
| 2 | 保存链残留 `\n` 改写 / `normalizedContent` 旧名 | 🟢 通过 | `PostNewPage.tsx:69` 仅 `content.trim()`；`PostEditPage.tsx:127` 仅 `content.trim()`；`useEditorPreview.tsx:17` 仅用 `trim()` 判空。全仓 `git grep "replace(/\n"` 与断点扫描 `replace(/\\n` 均 **0 命中**。`normalizedContent` 仅存于 `forumService.ts:334,391`，是「幂等去重」的独立概念（`normalizeContentForDup`），非本次删除的保存链旧名。 |
| 3 | `trim()` 边界风险（首行缩进被削 / 预览喂 trim 串） | 🟢 通过（既有行为，非本次引入） | 改前 `PostNewPage/PostEditPage` 同样是 `content.trim().replace(...)`（见 diff 删除行），削首行缩进属历史行为；本次未新增风险。预览 `useEditorPreview.tsx:17` 的 `isEmpty` 仅用于空态分支，`:28` 渲染传入的是原始 `content`（非 trim 串），符合要求。 |
| 4 | 同类残留（全仓扫 XMarkdown / 换行改写） | 🟢 通过 | `packages/forum/src` 内 `XMarkdown` 仅 `MarkdownView.tsx:2,8`（grep 实测）。其余命中全在 `test/`（`test/**` 里 mock 或 `forum-editor-color.steps.tsx:378,413,441,484` 直接用真实 `XMarkdown`）——单行 fixture、无换行内容，属测试夹具，**不在本次应改范围**。`packages/` 下 `replace(/\\n` = `No files found`。 |
| 5 | 下游消费方（contentPreview / autoTranslate / search / SEO） | 🟢 通过（含量级注记） | `forumService.ts:371`（createPost）、`:490`（updatePost）contentPreview 用 `replace(/[#*...~]/g,'').slice(0,200)`：**不剥换行**，但 `PostCard.tsx:112`/`SearchResultCard.tsx:47` 以纯文本 `<p>` 渲染，HTML 会折叠 `\n`，显示无差异（实际截断 200，非任务描述的 160）。`translateService.ts:386` `autoTranslate` 入参由 `\n\n` 变 `\n`；回写 `contentEn` 走 `repairTranslatedMarkdown`（`:335/:338`），渲染端已 `breaks:true`，单 `\n` 可正确断行；译文换行形态取决于上游 TMT，离线不可测，但无代码侧破坏。`searchService.ts:31-37` 只把 query 送云函数，客户端不碰 `\n`。SEO `PostDetailPage.tsx:420/442/460`：`\n` 在 meta/JSON-LD 中均合法，且 `pageDescription` 取自已折叠的 `contentPreview`。 |
| 6 | html 分支未被波及 | 🟢 通过 | 详情 `PostDetailPage.tsx:534-538` 与评论 `CommentItem.tsx:60-66` 仍是 `dangerouslySetInnerHTML={{ __html: sanitizeHtml(...) }}`；diff 只改了 markdown 的 else 分支。 |
| 7 | 测试判据可证伪 / 假绿 / 迁就实现 | 🟢 通过 | `s1:17` `paras:1 brs:2`：保存链再注入空行 → `paras:2` 红；`breaks:false` → `brs:0` 红。`s7:17` `dels:1 paras:1`：再注入空行 → `~~…` 被切段、`dels:0` 红（`mutB` 实测 3 failed 含场景 3）。BDD `scenario 4`（feature:23-26 / steps:253-255）断言「作者手打空行仍 2 段」，属终态防修坏断言。`scenario 1` 测 `updatePost` 载荷（中间态）但 `scenario 2` 测落库后 DOM，非只测中间值。未发现 `@skip` / 改 `testMatch` / 改 `timeout`；`jest.config.ts:5`、`jest.cucumber.json:6` 未在 diff 中。唯一注记：`s7` 的 `dels:1` 对 `breaks:false` 不敏感（软换行下 `del` 仍成），靠 `s1` 兜住。 |
| 8 | `repairTranslatedMarkdown` 移入 `MarkdownView` 后预览也跑 | 🟢 通过（可接受） | `MarkdownView.tsx:8` 对预览内容也执行修复；修复仅作用于**显示**（预览不落库），且与详情/评论既有行为一致。半截语法（缺 `)`）不匹配正则，不会被改坏；`[text]( url)` 这类会被顺手规范化，属与详情页对齐的显示层行为，可接受。附带一处极轻微视觉差异：空态 `useEditorPreview.tsx:28` 由「`<p>` 包裹」变为裸文本节点（`global.scss:289` 的 `p` 下边距不再生效），无功能影响。 |
| 9 | 删掉 `\n→\n\n` 后历史帖子（库中已是 `\n\n`）渲染 | 🟢 通过（推演） | marked `breaks:true` 仅把段落内**单个** `\n` 译成 `<br>`，`\n\n` 仍是段落边界。故历史 `\n\n` 数据渲染与改前一致（多段），兄弟「历史数据不改」决定成立；历史帖的「两行变段间距」不会被回溯修复，属已拍板接受。 |
| 10 | 死引用（`repairTranslatedMarkdown` / `XMarkdown`） | 🟢 通过 | 三处渲染点均已清理 import（`CommentItem.tsx:9-10`、`PostDetailPage.tsx:18-19`、`useEditorPreview.tsx:2-3`）。`repairTranslatedMarkdown` 仍有 `bilingual.ts:36` 定义 + `MarkdownView.tsx:3,8` + `translateService.ts:82,155,335,338` 使用；`XMarkdown` 仍有 `MarkdownView.tsx:2,8` 使用。无孤儿 import/标识符。 |

## 已实证（本轮自己跑的命令 + 字面输出）

1. `git --no-pager diff --stat` → `7 files changed, 18 insertions(+), 26 deletions(-)`（另有 3 个未跟踪新增：`MarkdownView.tsx`、`s7-*.json`、`test/integration/forum-markdown-newline/`）。
2. `git --no-pager grep -n "XMarkdown" -- "packages/**/*.tsx" "packages/**/*.ts"` → 仅 `test/**`（mock/step），src 侧由 grep 工具补充：`src` 只有 `MarkdownView.tsx:2,8`。
3. `git --no-pager grep -n "replace(/\n" ...` → `EXIT=1`（0 命中）；grep 工具 `replace(/\\n` over `packages` → `No files found`。
4. `git --no-pager grep -n "normalizedContent" ...` → 仅 `forumService.ts:334/340/391/394`（去重逻辑）。
5. `cd packages/forum; npx jest --config jest.cucumber.json --runInBand --testMatch "**/forum-markdown-newline.steps.tsx"` → `PASS ... (11.575 s)`；`Tests: 5 passed, 5 total`。
6. `cd packages/forum; npx tsc --noEmit -p tsconfig.json` → `TSC_EXIT=0`（无输出）。
7. `cd packages/forum; npx jest --config jest.config.ts --runInBand --silent` → `Test Suites: 24 passed, 24 total`；`Tests: 160 passed, 160 total`。
8. 变异日志复核（`.tmp` 已有基线，未重跑）：`mutA.log` 尾部 `Tests: 1 failed, 4 passed`（breaks:false）；`mutB.log` 尾部 `Tests: 3 failed, 2 passed`（恢复 `\n` 改写）；`p0-red.log` 尾部 `Tests: 4 failed, 1 passed`（改前）。与继承事实一致。
9. `node_modules/@ant-design/x-markdown/es/XMarkdown/index.js:78-86` → `const parser = useMemo(() => new Parser({ markedConfig: config, ... }), [config, ...])`；`core/Parser.js:58` → `this.markdownInstance.use(options.markedConfig || {})`。
10. `git --no-pager diff --check` → `CHECK_EXIT=0`（无空白错误）。
11. `Select-String E2E-OPERATIONS.md "s7-markdown-strikethrough"` → `:101` 新增行存在。
12. `.tmp/bot-bdd-after.log` / `bot-tsc-after.log`(空) / `bot-unit-after.log`（`160 passed`）均存在，与本轮复核一致。

## 建议（可执行）

1. （可选，覆盖冗余）`packages/forum/test/e2e/scenarios/general/s7-markdown-strikethrough.json:17`：若想让 s7 也独立证伪 `breaks:false`，把期望改为同时断言断行形态，例如 `expect: "dels:1 paras:1 brs:1"`（内容为两行，`breaks:true` 时应有 1 个 `<br>`）。当前 `s1` 已覆盖，非必须。
2. （文档）`packages/forum/src/api/translateService.ts:384` JSDoc `@param content 内容（需已按页面要求规范化处理）` 已随本次删除 `\n→\n\n` 规范化而失效，改为「内容（原文，不再做换行规范化）」。
3. （可选，视觉）`packages/forum/src/hooks/useEditorPreview.tsx:28` 空态文案当前是裸文本（不再经 `XMarkdown` 包成 `<p>`）；如需与正文段落样式一致，可 `<div className="markdown-content"><p>{t(...)}</p></div>` 或直接复用空态组件。无功能影响，非阻塞。
