# E2E 运行手册（Playwright）

本仓库的 E2E 使用 Playwright + Chromium，真实浏览器跑 `e2e/` 下的冒烟用例。
按 G61，E2E 只新增三类场景：GPU 帧、真浏览器能力、冒烟；本目录当前只有 1 条冒烟。

## 前置条件

1. 依赖已安装：`yarn install`
2. 已安装 Chromium（首次或换机）：
   ```bash
   npx playwright install chromium
   ```
3. UI 已构建（Playwright 的 webServer 会自己起 daemon，但不会替你 build UI）：
   ```bash
   yarn build:ui
   ```

`playwright.config.ts` 的 `webServer` 会自动执行：

```bash
node --import tsx packages/gm-daemon/src/index.ts
```

并注入：

| 变量 | 值 |
|---|---|
| `GM_PORT` | `GM_E2E_PORT`（默认 `43110`） |
| `GM_PROJECTS_DIR` | `<repo>/.tmp/pw-projects` |
| `GM_REPO_ROOT` | 当前仓库根 |

等待 `http://127.0.0.1:<port>/api/health` 就绪后开始测试；测试结束自动关闭 daemon。

## 怎么跑

```bash
# 跑全部 E2E（当前 1 条冒烟）
yarn test:e2e

# 只跑冒烟
npx playwright test e2e/smoke.spec.ts

# 换端口
$env:GM_E2E_PORT=43111; yarn test:e2e

# 打开报告 / 调试
npx playwright test --debug
npx playwright show-report
```

## 冒烟用例覆盖什么

`e2e/smoke.spec.ts`：

1. 打开首页，`app-shell` 可见（同源首页已注入 `window.__GM_TOKEN__`）。
2. `window.__GM_MOD_HOST__` 就绪且加载了 `flow-new-game`、`flow-run-game`。
3. 填需求 → 提交 → 出现“已创建项目”。
4. 点“运行” → iframe 预览里能看到需求文本。
5. 撤销 → 重做，再次运行仍能看到需求文本。
6. 记录到 `/mods/flow-new-game/dist/static/js/main.js` 的 200 响应。

## 注意

- E2E 依赖真实浏览器与构建产物；**不新建**冒烟之外的场景（G61）。
- 端口被占用时用 `GM_E2E_PORT` 换端口；`.tmp/pw-projects` 可安全删除。
- 若失败先看 daemon 是否成功监听 `/api/health`，再确认 `yarn build:ui` 是否产出 `packages/gm-ui/dist`。
- `yarn verify:e2e` 是不依赖浏览器的接口级快速自检；`yarn test:e2e` 才是真浏览器冒烟。
