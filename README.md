# GameMagic

自动开发游戏的平台：只输入提示词，查看/运行游戏与工具，封装内部细节；共享数据并自我进化。

- 设计文档：`笔记/项目文档/changes/`
- 技术栈：monorepo（yarn workspace）+ TypeScript + tsrs + ReScript（纯函数/算法）+ 每包 BDD/E2E
- 架构：小核心（kernel）+ 全模组（game-modules / platform-modules）

## 目录

- `packages/` — kernel / daemon / ui / shared
- `game-modules/` — 游戏能力模组（用户游戏用）
- `platform-modules/` — 平台能力模组（流程/门禁/工具/面板/管线）
- `templates/` — 项目脚手架模板
- `笔记/` — 平台自己的 issue / changes / specs / 代码笔记

## 快速开始（怎么跑起来）

```bash
yarn install
yarn start         # prestart 自动 build UI / 模组 / 模板，随后启动 daemon
```

打开 `http://127.0.0.1:43100/`：新建项目 → 查看步骤/事件 → 运行 → AI 改代码 → 部署。

- 端口：`GM_PORT`（默认 43100）
- 项目输出目录：`GM_PROJECTS_DIR`（默认 `D:\Github\GameMagic-projects\`）
- 只构建不启动：`yarn build`
- 本地调试用的 UI 令牌：`node --import tsx packages/gm-daemon/src/index.ts --print-token`
  （令牌同时注入同源首页的 `window.__GM_TOKEN__`；`.gamemagic/runtime/token` 为 0600 文件，
  `/api/session` 已恒为 404，不再经 HTTP 交换令牌）

验收脚本：

```bash
yarn verify:skeleton
yarn verify:flow
yarn verify:boundary
yarn verify:e2e
yarn verify:spawn-env
yarn spec:sanity
yarn test
yarn typecheck
```

真浏览器 E2E 冒烟：`yarn test:e2e`（前置条件与调试方式见 `docs/E2E-OPERATIONS.md`）。

## V0.2：Agent 笼子 / MCP / 便携版

### 七道检测（D38）

agent 的输出只能是 `Patch`（整文件写入）。平台依次执行：
**①结构 → ②范围 → ③机制 → ④依赖 → ⑤类型 → ⑥运行 → ⑦测试**。
前四道是纯机器判定；⑤–⑦在隔离副本上真跑（真 `tsc`、真浏览器/静态服务、真测试命令）。
全过才 `work.apply`；任一道不过则停在原地、项目文件不变，事件流记录

- `cage.check { id, name, ok, skipped, detail }`（每道一条）
- `cage.passed` / `cage.blocked` / `ai.patch.failed`
- `ai.patch.applied { files, fileCount, checkpointSeq, checks }`

细节：

- ①结构不过会带 `PATCH_EXAMPLE` 重试，最多 3 次。
- ②范围除“不得改 scope 外文件”外，还校验 `mustTouch`：patch 必须命中声明目标，否则同样卡在第 2 道。
- ⑦只跑 jest；项目没有 test 脚本、脚本不是 jest、或 `.feature` 未被任何测试 `loadFeature` 加载时，
  该道标记为 `skipped: true`（`ok: true` 但**明确未执行**），绝不冒充通过。
- 直接调用 `work.apply` 且未携带七道全绿结果会返回 `E_CAGE_REQUIRED`；真项目只有过笼子才会被写。

### AI 改代码怎么用

1. 选中项目，在 AI 面板输入提示词（例如“把首页标题改成测试标题”）。
2. daemon 把项目复制到 `<project>/.gamemagic/work/<runId>/`（排除 `.gamemagic` / `node_modules` / `dist`），
   让本地 hermes 只在副本里改，绝不直接动真项目。
3. 运行结束后按 `sessions.cwd` 定位会话、读取 messages，归一化为 analyze/plan/edit/verify/done 五阶段，
   生成 `work.diff` 供审阅。
4. 点“应用”才走七道笼子；全过写回真项目并生成检查点（可 undo/redo）；点“丢弃”删除副本。
5. MCP 客户端（hermes）只能写 work 副本，真 `project` 根只读；写回真项目的唯一入口是过笼子的 `work_cageApply`。

### 把 daemon 注册为 hermes 的 MCP server（D21）

daemon 在 `POST /mcp` 提供 Streamable HTTP MCP（JSON-RPC 2.0）。
它与 `/api/rpc` 共用同一套原语与守卫（`assertWithin` / proc 白名单），
但使用**独立的受限令牌**：MCP 令牌见 `.gamemagic/runtime/token.mcp`（0600），
UI 全能力令牌见 `.gamemagic/runtime/token`，两者不通用；`/api/session` 不交换令牌（恒 404）。

在 hermes 的 `config.yaml` 里加（`headers` 写法以你所用 hermes 版本的 MCP 配置语法为准）：

```yaml
mcp_servers:
  gamemagic:
    url: "http://127.0.0.1:43100/mcp"
    headers:
      X-GM-Token: "<.gamemagic/runtime/token.mcp 的内容>"
```

工具集是 **fail-closed 显式白名单**（未列即不可调），只暴露：

`fs_read` / `fs_list` / `fs_write` / `fs_mkdir` / `fs_rm` /
`work_create` / `work_diff` / `work_cageApply`

其中写操作只允许落在 `work` 根，`project` 根只读；业务流、`work_apply`、
`state.*` 写、`proc.*`、`auth.tcb.*` 都不在 MCP 暴露面上。

### 子进程环境白名单与门禁

所有 daemon 派生的子进程（hermes / tcb / `proc.exec` / `proc.spawn` / cage 的 tsc、jest）都只拿
`sanitizeChildEnv()` 过滤后的环境：疑似凭据变量（SECRET/KEY/TOKEN/CREDENTIAL/PASSWORD）
与 `NODE_OPTIONS` / `NODE_PATH` 一律剔除；`proc.*` 还拒绝 `node -e/-p/-r` 等内联/预加载参数
以及 `node --run`（返回 `E_SPAWN_DENIED`）。
`yarn verify:spawn-env`（也接在 `yarn test` 前置）扫描所有 spawn 站点，未过滤即失败。

### agent 分发（D30）与绿色便携版（D22/D23）

- 探测顺序：`GM_HERMES_ENTRY` → PATH → `~/AppData/Local/hermes` → `<repo>/agent/`
- 版本门槛：`hermes --version` 低于最低版视为不可用；`sys.agent.provision` 返回
  `{ needDownload, sizeBytes, url, hint }`
- 下载源走 `GM_AGENT_URL`。V0.2 只做下载器骨架 + sha256 校验 + 解压到 `<repo>/agent/`，
  **正式源待发布**
- 使用内置 agent 时 `HERMES_HOME=<repo>/.agent-home/`，绝不写用户目录
- 便携版：`yarn build:portable`（或 `node scripts/build-portable.ts`）产出
  `dist-portable/{gamemagic.exe, runtime/node.exe, app/daemon.js, ui/}`
  自检：`dist-portable/runtime/node.exe dist-portable/app/daemon.js --version`

## V0.1 Known Limitations

V0.1 刻意保持极简，以下明确不做（留待后续版本）：

1. 不做 Webpack / Vite 构建链（用户游戏运行 = `node server.cjs` 静态服务器；平台 UI 用 esbuild 打包，非 webpack/vite）
2. 不引 UI 库（AntD）、路由库、状态管理库
3. 不做模组依赖拓扑 / 热更新 / 卸载
4. 不做状态机迁移表 / 非法迁移校验（线性步骤 + undo 即可）
5. 不做 CSRF token / 鉴权（仅绑定回环地址；状态变更端点（POST）校验 Origin，无 Origin 的本地 curl 请求放行，属已知缺口）
6. 不做多项目并发任务 / 任务队列
7. 不做 auto-fix / 代码审核 / refactor / 巡检
8. 不做 Tripo / MMD / 声音 / 粒子等内容管线
9. 不做 Worker（双域都不做）
10. 不做云端 / 多租户 / 计费
11. 不做「AI 润色首页」，仅保留 `GET /api/health` 的 hermes 可用性探测
12. 笔记目录不自动归档（V0.1 只建目录，不写归档逻辑）
13. E2E 用 fetch 回退（不启动真实浏览器）：V0.1 **无真实浏览器渲染与交互验证**，UI 仅保证接口与静态壳可用
14. undo 建项目后项目标记为 revoked（从列表隐藏，run/deploy 拒绝），不做物理删除/回收站
15. 项目 id 字符集未统一：`toProjectId` 允许 `&` 与中文，而部署侧 `SAFE_ID=/^[A-Za-z0-9._-]+$/` 更严，此类项目名可创建但不可部署；V0.1 由 UI 自动命名规避，V0.2 统一字符集
16. `verify-kernel-boundary.mjs` 的拼接检测仅覆盖 `+` 与 `[].join("")`，不覆盖模板字符串 / `.concat()` / `String.fromCharCode()`，且不扫 `dist` 与模组目录；V0.2 换 AST 扫描
