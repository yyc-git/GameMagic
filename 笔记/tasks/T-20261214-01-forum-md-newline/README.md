---
id: T-20261214-01
title: 论坛 Markdown 单换行被改写成空行（两行变三行）+ 跨行删除线失效
kind: fix
status: done
owner: hermes-bot
depends_on: []
created: 2026-12-14
updated: 2026-12-14
evidence_required: true
---

# T-20261214-01-forum-md-newline — 论坛 Markdown 换行/删除线保真

仓库：`D:/Github/GameMagic`（packages/forum）；分支 `main`；无 wt（独立仓）。

## 目标

作者在论坛 markdown 编辑器里写「两行」，保存后仍是两行（详情页同一段落内换行）；跨行 `~~…~~` 正常出现删除线；作者手写空行仍分段落。

## 现状 / 起点（已实测）

| # | 事实 | 证据 |
|---|---|---|
| 1 | 保存链把每个 `\n` 改写成 `\n\n`：`PostNewPage` / `PostEditPage` / `useEditorPreview` 三处 | `packages/forum/src/pages/PostNewPage.tsx:70-72`、`src/pages/PostEditPage.tsx:128-130`、`src/hooks/useEditorPreview.tsx:12-14` |
| 2 | 三处渲染点 `XMarkdown` 未传 `config`（marked 默认 `breaks:false`，单 `\n` 不产生 `<br>`） | `src/pages/PostDetailPage.tsx:540`、`src/components/comment/CommentItem.tsx:68`、`src/hooks/useEditorPreview.tsx:31` |
| 3 | marked 实测：`"a\nb"` 默认 → `<p>a\nb</p>`（无 br）；`breaks:true` → `<p>a<br>b</p>`；`"~~a\n\nb~~"` → 拆两段、无 `<del>` | `.tmp/md-probe.mjs` 输出（本任务） |
| 4 | 既有 E2E `s1-markdown-linebreaks` 只断言三段文本「存在」（`has1/has2/has3`），对空行注入零判据 = 假绿 | `packages/forum/test/e2e/scenarios/general/s1-markdown-linebreaks.json` |

## 边界

- 做什么：删保存链 3 处规范化；新增单一 `MarkdownView` 组件（`config={{ gfm: true, breaks: true }}`）供 3 处渲染点共用；升级 E2E s1 判据；补 BDD `forum-markdown-newline`。
- 不做什么：不改编辑器存储形态（仍 markdown）；不改历史帖子数据（见 Q1）；不动 CSS 段落间距；不改评论写入链。
- 依赖：无。

## 验收判据

- [ ] `npx jest --config jest.cucumber.json --testMatch "**/forum-markdown-newline.steps.tsx"` → `Tests: 5 passed`
- [ ] 回退变异（还原任一规范化 / 去掉 `breaks:true`）→ 对应断言转红（贴输出）
- [ ] `yarn typecheck`（forum 包）零新增错误
- [ ] E2E `s1-markdown-linebreaks` 升级后 local 环境 PASS，且旧断言（仅文本存在）不再作为唯一判据

## 过程记录

- 2026-12-14 04:0x：INIT `oc_1797221236736_91ba` / `wf_1797221258651_b9aa07a0`；P0 完成：BDD `forum-markdown-newline` 5 场景 → `4 failed, 1 passed`（失败均为断言失败，非符号缺失）。
