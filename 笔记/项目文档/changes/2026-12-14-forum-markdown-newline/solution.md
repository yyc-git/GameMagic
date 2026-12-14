# 论坛 Markdown 单换行被改写为空行 + 跨行删除线失效 — 修复方案与验证

- 仓库：`D:/Github/GameMagic`，分支 `main`，改动仅留在工作区（无 git 写操作）。
- 任务：T-20261214-01-forum-md-newline。
- 轮次：B2（实现 + 变异回退验证）。
- 运行环境：Windows + PowerShell 5.1。

---

## 0. 本轮验证的假设

**本轮验证哪个假设**：改渲染配置（`breaks:true`）+ 停止保存链把 `\n` 改写为 `\n\n`，能同时修好「两行变三行」与「跨行删除线失效」，且不破坏作者手打空行的分段语义。该假设可被证伪：若关掉 `breaks` 或恢复保存链改写，本 BDD 必须转红。

**假设被否则换哪个信息源**：若假设被否（改这两处仍不能同时满足 5 场景），改看 `D:/Github/GameMagic/.tmp/md-probe.mjs` 对 `marked` 的实测输出（`{breaks:true}` / `\n\n` 语义）与渲染后 DOM 结构探针（`.post-detail-content` 内 `p`/`br`/`del` 计数），必要时对照 `@ant-design/x-markdown` 官方 `Parser.js` / `interface.d.ts` 的 `config` 契约。

---

## 1. 根因（两因互锁）

1. 保存链为避免「单换行不换行」，把作者每个 `\n` 主动改成 `\n\n`（`PostNewPage.tsx:69-72`、`PostEditPage.tsx:127-130`、`useEditorPreview.tsx:17-20`）。
2. 三处渲染点 `XMarkdown` 未传 `config`，`marked` 默认 `breaks:false`，单 `\n` 不产 `<br>`。

`\n\n` 在 CommonMark 是段落边界，于是两行变成两段（视觉三行），且 `~~跨行…~~` 被段落切开，删除线失效。删除线本身没坏。

---

## 2. 逐条改动（file:line + 改前 → 改后）

| # | 文件:行 | 改前 | 改后 |
|---|---|---|---|
| 1 | `packages/forum/src/components/common/MarkdownView.tsx:1-9`（新增） | 无 | 新增单一渲染组件：模块级 `const MARKDOWN_CONFIG = { gfm: true, breaks: true }`（`:5`），`<XMarkdown config={MARKDOWN_CONFIG}>{repairTranslatedMarkdown(content)}</XMarkdown>`（`:8`） |
| 2 | `packages/forum/src/pages/PostDetailPage.tsx:540` | `<XMarkdown>{repairTranslatedMarkdown(selectLocalized(post, currentLang, 'content'))}</XMarkdown>` | `<MarkdownView content={selectLocalized(post, currentLang, 'content')} />`（html 分支不动） |
| 3 | `packages/forum/src/components/comment/CommentItem.tsx:68` | `<XMarkdown>{repairTranslatedMarkdown(displayContent)}</XMarkdown>` | `<MarkdownView content={displayContent} />`（html 分支不动） |
| 4 | `packages/forum/src/hooks/useEditorPreview.tsx:17,28` | `normalizedContent = (content||'').replace(/\n/g,'\n\n').replace(/\n{3,}/g,'\n\n')`；`<XMarkdown>{normalizedContent || 空态}</XMarkdown>` | `const isEmpty = (content || '').trim() === '';`；`{isEmpty ? 空态文案 : <MarkdownView content={content} />}`（渲染拿原文，只有空态判断用 trim） |
| 5 | `packages/forum/src/pages/PostNewPage.tsx:69,80,84` | `normalizedContent = content.trim().replace(/\n/g,'\n\n').replace(/\n{3,}/g,'\n\n')` | `const trimmedContent = content.trim();`；`autoTranslate(title.trim(), trimmedContent)`；`content: trimmedContent` |
| 6 | `packages/forum/src/pages/PostEditPage.tsx:127,132,163` | 同上 `normalizedContent` | `const trimmedContent = content.trim();`；`autoTranslate(..., trimmedContent)`；`content: trimmedContent` |
| 7 | `packages/forum/src/pages/PostDetailPage.tsx:5,20` / `CommentItem.tsx:4,12` / `useEditorPreview.tsx:3` | `import { XMarkdown } ...`、`repairTranslatedMarkdown` 引用 | 删除 `XMarkdown` import；`bilingual` 仅保留 `selectLocalized`；新增 `MarkdownView` import |
| 8 | `packages/forum/test/e2e/scenarios/general/s1-markdown-linebreaks.json:17` | 断言三段文本存在（`has1/has2/has3`，假绿） | 结构判据 `'paras:'+p+' brs:'+br`，`expect = "paras:1 brs:2"` |
| 9 | `packages/forum/test/e2e/scenarios/general/s7-markdown-strikethrough.json`（新增） | 无 | 内容 `~~跨行删除线\n测试~~`，`expect = "dels:1 paras:1"` |
| 10 | `packages/forum/test/e2e/E2E-OPERATIONS.md:101` | 场景表无 s7 | 新增一行 `s7-markdown-strikethrough` |

未改动 `.feature` / `.steps.tsx` / `jest.cucumber.json` / `jest.config.ts`；未清理无关代码。

---

## 3. 资源族枚举（G12：族 / 来源 file:line / 判定）

| 消费族 | 来源 file:line | 判定 |
|---|---|---|
| 详情页正文渲染 | `packages/forum/src/pages/PostDetailPage.tsx:540` | **已改** → `MarkdownView`，统一 `breaks:true` + `repairTranslatedMarkdown` |
| 评论正文渲染 | `packages/forum/src/components/comment/CommentItem.tsx:68` | **已改** → `MarkdownView` |
| 编辑器预览渲染 | `packages/forum/src/hooks/useEditorPreview.tsx:28`（空态判断 `:17`） | **已改** → `MarkdownView`，删除换行规范化 |
| 发帖写库内容 | `packages/forum/src/pages/PostNewPage.tsx:69,80,84` | **已改** → 仅整体 trim，不再插入空行 |
| 编辑写库内容 | `packages/forum/src/pages/PostEditPage.tsx:127,132,163` | **已改** → 仅整体 trim，不再插入空行 |
| 渲染唯一源（新族） | `packages/forum/src/components/common/MarkdownView.tsx:5,8` | **已改/新增** → 模块级 `MARKDOWN_CONFIG`，避免每次 render 新对象重建 Parser |
| 评论写入链（`SimpleEditor`→`CommentForm`） | 无 `XMarkdown` / 无 `normalize` | **不改 + 理由**：该链本来就不改写换行，只有渲染侧问题，渲染侧已由 `CommentItem` 改 `MarkdownView` 覆盖 |
| html 正文分支（详情页 / 评论） | `PostDetailPage.tsx:534-538`、`CommentItem.tsx:60-66` | **不改 + 理由**：`contentType === 'html'` 走 `dangerouslySetInnerHTML`，与 markdown 换行无关，保持原行为 |

---

## 4. 验证结果

### 4.1 本 BDD（真链：编辑页保存 → 详情页渲染 / 真实预览 hook）

改动前基线（bot 实测）：`Tests: 4 failed, 1 passed, 5 total`。
改动后：

```
Test Suites: 1 passed, 1 total
Tests:       5 passed, 5 total
```

日志：`.tmp/b2-green.log`。

### 4.2 变异 A（`MARKDOWN_CONFIG.breaks` → `false`）

- MD5 变异前：`4FD6F75675F8F68FE4FC30899D4EBE47`
- MD5 变异后：`0010A671E4E509451F5F74087981C190`
- 结果：`Tests: 1 failed, 4 passed, 5 total`（RED）
- 失败点：`Two lines written in the editor stay in one paragraph after saving` 的
  `the paragraph contains a line break element so the two lines stay in one block`
  → `Error: expect(received).not.toBeNull()` / `Received: null`（`breaks:false` 无 `<br>`）。
- 说明：brief 预期「Received length: 2」；本变异下保存内容仍是单 `\n`，`p` 数仍为 1，真正先触发的是 `<br>` 断言（`Received: null`）。断言未被改动，红已成立；brief 中的 `Received length: 2` 实际出现在变异 B（见 4.3）。
- MD5 还原后：`4FD6F75675F8F68FE4FC30899D4EBE47`（与变异前一致）→ 再跑 `Tests: 5 passed, 5 total`（`.tmp/b2-mutA-restore.log`）。

### 4.3 变异 B（`PostEditPage.tsx` `trimmedContent` 恢复 `content.trim().replace(/\n/g, '\n\n')`）

- MD5 变异前：`0387C3F9C9C1FF0517820738C743FAB8`
- MD5 变异后：`04FAFE0E387AA3D15945031D95CFB881`
- 结果：`Tests: 3 failed, 2 passed, 5 total`（RED），关键失败：
  - 场景 1 `the content handed to updatePost keeps exactly one line feed` → `expect(received).toBe(expected)`（实参多了一个 `\n`）
  - 场景 2 `the rendered content block has exactly 1 paragraph` → `Expected length: 1` / `Received length: 2` / `[<p>预制件：</p>, <p>如军车模型等</p>]`
  - 场景 3 `the rendered content block contains a strikethrough element` → `Received: null`（跨块删除线失效）
- MD5 还原后：`0387C3F9C9C1FF0517820738C743FAB8`（与变异前一致）→ 再跑 `Tests: 5 passed, 5 total`（`.tmp/b2-mutB-restore.log`）。

### 4.4 类型检查

`npx tsc --noEmit -p tsconfig.json` → `error TS` 命中 **0**（与基线 0 一致，`.tmp/b2-tsc.log`）。

### 4.5 既有单测

`npx jest --config jest.config.ts --runInBand --silent`：

```
Test Suites: 24 passed, 24 total
Tests:       160 passed, 160 total
```

（`.tmp/b2-unit.log`；与改动前同口径全绿。）

### 4.6 E2E

按 brief 要求本轮**未跑** E2E（需 dev-server + 登录态，由 bot 在 M 阶段执行）。已更新/新增场景：`s1-markdown-linebreaks`、`s7-markdown-strikethrough`，并登记到 `E2E-OPERATIONS.md`。

---

## 5. 工作区改动清单（仅本任务相关）

```
 M packages/forum/src/components/comment/CommentItem.tsx
 M packages/forum/src/hooks/useEditorPreview.tsx
 M packages/forum/src/pages/PostDetailPage.tsx
 M packages/forum/src/pages/PostEditPage.tsx
 M packages/forum/src/pages/PostNewPage.tsx
 M packages/forum/test/e2e/E2E-OPERATIONS.md
 M packages/forum/test/e2e/scenarios/general/s1-markdown-linebreaks.json
?? packages/forum/src/components/common/MarkdownView.tsx
?? packages/forum/test/e2e/scenarios/general/s7-markdown-strikethrough.json
?? packages/forum/test/integration/forum-markdown-newline/   （任务预置 feature/steps，未改）
```

`笔记/tasks/T-20261214-01-forum-md-newline/README.md` 为本任务派发单（未改）。无 `packages/forum/**` 之外的他人脏改动。
