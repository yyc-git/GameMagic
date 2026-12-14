# Forum E2E 操作手册

> 编写 forum E2E scenario JSON 时的操作参考。每种操作对应一个 blocks 积木（`.cjs`）。
> 进行 E2E 测试时，先查本文档找到对应的操作积木，再拼装到 scenario 中。
> 测试完成后，将本次新增的操作记录到本文档。

---

## 环境配置

环境通过 `--env` 参数指定，**禁止**硬编码到积木或 scenario JSON 中。

```bash
# 本地环境（需先启动 dev server，端口 8094）
node e2e-runner.cjs scenarios/general/s6-toolbar-upload-image.json --env local

# SCF 线上环境
node e2e-runner.cjs scenarios/general/s6-toolbar-upload-image.json --env scf
```

- `local` — 本地 dev server：http://localhost:8094
- `scf` — SCF 线上 URL
- 运行目录固定为 `packages/forum/test/e2e/`

## 运行命令

```bash
cd packages/forum/test/e2e

# 跑单个场景
node e2e-runner.cjs scenarios/general/s1-markdown-linebreaks.json --env local

# 回归门禁（general 全量）
node e2e-runner.cjs scenarios/general/s1-markdown-linebreaks.json --env local
node e2e-runner.cjs scenarios/general/s2-bug-subproject.json --env local
node e2e-runner.cjs scenarios/general/s3-comments.json --env local
node e2e-runner.cjs scenarios/general/s4-search.json --env local
node e2e-runner.cjs scenarios/general/s5-tag-filter.json --env local
node e2e-runner.cjs scenarios/general/s6-toolbar-upload-image.json --env local
node e2e-runner.cjs scenarios/general/s7-markdown-strikethrough.json --env local
```

每个场景输出 `=== Test Result ===` 与 `Result: PASSED/FAILED`，全部 PASSED 才算通过。

## 运行产物与校验

每次运行产出唯一目录 `__runs__/<runId>/`：
`meta.json` / `manifest.json`（每文件 sha256）/ `scenario.json` / `logs/` / `screenshots/` / `state/` / `perf/`。

```bash
# 校验一次运行是否自洽（0 全过 / 1 有 FAIL / 2 用法错误）
node check-run-bundle.cjs __runs__/<runId>
```

[历史] 旧平铺 `__logs__/`、`screenshots/` 已停写，仅留档。
坏场景文件或 runId 目录创建失败时不产 bundle（此时无 run 可指）。

## 积木清单

| 积木 | 功能 | 参数 |
|------|------|------|
| `browser` | 启动浏览器窗口 | `headless`: 无头模式（默认 true） |
| `navigate` | 跳转到页面路径 | `path`: 路径（如 `/`） |
| `sleep` | 等待 | `ms`: 毫秒 |
| `evaluate` | 在页面执行 JS | `code`: 函数表达式；`expect`: 结果字符串断言（可选） |
| `clickText` | 点击包含指定文本的元素 | `text`: 文本, `timeout`: 超时 |
| `fillInput` | 填充输入框 | `placeholder`: 占位符, `value`: 值, `isTextarea`: 是否为 textarea |
| `selectAntdOption` | 选择 Ant Design 下拉选项 | `label`: 选项文字, `nth`: 第几个 |
| `login` | 登录 | `user`: 用户名 |
| `register` | 注册用户 | `user`: 用户名 |
| `setupApp` | 初始化应用/store | - |
| `uploadFile` | 通过真实 filechooser 上传文件 | `text`: 触发按钮文本, `filePath`: 文件相对路径, `timeout`: 超时（默认 15000） |
| `debug` | 调试辅助 | - |

### uploadFile（新增积木）

真实模拟文件上传（工具栏图片按钮路径）。兼容按钮 `onClick` 内部调用 `fileInput.click()` 与直接点击 `<input type="file">` 两种方式。

```json
{ "type": "uploadFile", "text": "图片", "filePath": "assets/upload-test.png" }
```

**参数：**
- `text` - 触发上传的按钮文本（如 `"图片"`，必填）
- `filePath` - 测试文件路径，相对 e2e 运行目录（如 `assets/upload-test.png`，必填）
- `timeout` - 等待 filechooser 超时毫秒（默认 15000）

**实现原理：** `page.waitForEvent('filechooser')` 监听 → Playwright 可信 `click` 按钮（React onClick → `fileInput.click()`）→ 失败则兜底直接点击第一个 file input → `chooser.setFiles()`。

**依赖：** `deps: ['browser']`（需要 `ctx.page`）。

## 场景清单（general）

| 场景 | 功能 |
|------|------|
| `s1-markdown-linebreaks` | 发帖 markdown 换行渲染 |
| `s2-bug-subproject` | bug 帖子子项目（⚠️ 陈旧：subProject 字段已移除，见下） |
| `s3-comments` | 评论流程 |
| `s4-search` | 搜索 |
| `s5-tag-filter` | 标签筛选 |
| `s6-toolbar-upload-image` | 工具栏图片上传 → markdown `![image](url)` 插入（含新积木 `uploadFile`） |
| `s7-markdown-strikethrough` | 跨行 `~~删除线~~` 渲染为单个 `<del>` 且保持一个段落 |

> ⚠️ **s2-bug-subproject 已知陈旧**：该场景断言 `.forum-editor-subproject-select`，但论坛功能已移除 bug 帖子的 subProject 字段（commit `99a49ebfc`，2026-07-28），场景创建于 2026-07-19 未同步更新。跑该场景会 FAILED，与图片粘贴功能无关，属场景脚本陈旧，需更新场景后修复。

## 新增积木指南

每次完成或停止 E2E 测试后，检查是否产生了新的操作模式：

1. **如果是现有的积木组合即可实现** → 不新建，保持积木简洁
2. **如果是新的原子操作**（无法用现有积木组合）→ 新建积木 `.cjs` 文件
3. **如果是常用的组合模式** → 在本文档"常见操作组合"中记录，不新建积木
4. **新建积木要素**：
   - JSDoc 注释（说明功能、参数、用法示例）
   - 命名见名知义
   - `deps: ['browser']`（需要页面时）
   - 所有参数有合理默认值

> 示例：`uploadFile`（2026-08-01 新增，用于图片粘贴/上传功能的 E2E 验证）。
