# V0.1 复审后续修复说明（N1–N4）

- 修复对象：`c003f64` 复审发现（见 `rereview-report.md`）
- 范围：N1（必修）+ N2/N3/N4（顺手）
- 约束：不改写历史 commit；本文件用于补充说明

## N1：Windows 真实部署回归

- 原因：`spawnSync("tcb", …, { shell: false })` 在 Windows 上无法执行 npm 安装的 `tcb.cmd` shim，返回 `ENOENT`。
- 修法：不 spawn shim，改为解析 tcb 的 JS 入口后用 `spawnSync(process.execPath, [entry, ...args], { shell: false })` 执行。
- 探测顺序：`GM_TCB_ENTRY` → npm 全局根下的 `@cloudbase/cli/bin/tcb.js`（Windows 实际为无扩展名 `bin/tcb`）→ 本地 `node_modules` → `require.resolve` → PATH 中 `.cmd` shim 内解析。
- 未找到时返回明确错误与 `GM_TCB_ENTRY` 提示，并透传到 UI。
- 验收：`scripts/verify-flow.mjs` 新增**真实执行** `<entry> --version` 冒烟（退出码 0 且输出含版本号）；本机无 tcb 时明确失败并打印安装指引，不再静默跳过。

## N2：commit 措辞与实际不符（#6）

- `c003f64` 声称「删整个项目目录（project.removed 事件）」。
- **实际实现 = revoked 标记方案（B 方案）**：不删除目录，`config.json` 置 `revoked: true`，发出 `project.revoked` 事件；列表隐藏、run/deploy 拒绝。
- 因此 commit message 措辞有误（历史 commit 不改）。
- 已删除 `gm-shared` 中从未发出的 `project.removed` 事件类型，避免误导。

## N3：`packages/*/dist/` 旧构建产物

- 清理 `packages/*/dist/`（均在 `.gitignore` 中）；`packages/gm-ui/dist` 在验收前由 `yarn build:ui` 重新生成。
- 已确认 `packages/gm-daemon/package.json` 入口为 `src/index.ts`（非 `dist`）。

## N4：undo 后 UI 不刷新项目列表

- `undo()` 成功后 `await refreshProjects()`；若项目已被撤销（不在列表）则清空选中与事件。
- SSE 收到 `project.revoked` / `task.undo` 时刷新项目列表，并在事件属于当前选中项目时清空选中、预览与回退 URL。
