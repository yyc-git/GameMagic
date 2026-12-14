# 验收结论 — T-20261214-01 论坛 Markdown 换行 / 删除线

- 状态：**通过**（兄弟 2026-12-14 手动验证「没问题了」）
- 交付形态：commit `5ef29d1` + 线上部署 `gm_forum/`（bundle `main.a1c17e27.js`）

## 病象 → 结果

| 兄弟报的病象 | 修复后 |
|---|---|
| 两行换行保存后变三行 | 两行紧贴（同一段落内 `<br>`），落库内容与输入逐字一致 |
| `~~跨行内容~~` 注释无效 | 两行连续删除线（`<del>` 跨行生效） |

## 判据（全部 bot 自跑）

| 项 | 结果 |
|---|---|
| BDD `forum-markdown-newline` 5 场景 | 改前 `4 failed,1 passed` → 改后 `5 passed` |
| 变异 A（`breaks:false`） | `1 failed,4 passed`（`<br>` 断言红） |
| 变异 B（恢复 `\n→\n\n`） | `3 failed,2 passed` |
| tsc（forum 包） | 0 条（基线 0） |
| 既有单测 | 24 suites / 160 tests 全绿 |
| C1 首审 | 通过无阻塞 |
| C1-r2 复审 | 通过无阻塞 |
| E2E s1（本地真浏览器） | `paras:1 brs:2` PASSED |
| E2E s1 断开变异 | `brs:0` FAILED（证明可证伪） |
| E2E s7 | `dels:1 paras:1 brs:1` PASSED |
| 线上 index | HTTP 200，引用 `main.a1c17e27.js` |
| 线上 bundle | HTTP 200，含 `gfm:!0` + `breaks:!0` |

## 已知边界（兄弟拍板接受）

- 历史帖子库中的 `\n\n` **不回填**；旧帖渲染与改前一致（`breaks:true` 不改 `\n\n` 段界）。
- 保存链保留整体 `content.trim()`（既有行为，非本次引入）：以缩进开头的首行会被削。
