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

## V0.1 快速开始

```bash
yarn install
yarn build:ui      # 构建 packages/gm-ui/dist
yarn start         # 启动 daemon: http://127.0.0.1:43100
```

打开 `http://127.0.0.1:43100/`：新建项目 → 查看步骤/事件 → 运行 → 部署。

项目输出目录默认 `D:\Github\GameMagic-projects\`，可用 `GM_PROJECTS_DIR` 覆盖；端口用 `GM_PORT` 覆盖。

验收脚本：

```bash
yarn verify:skeleton
yarn verify:flow
yarn verify:boundary
yarn verify:e2e
yarn spec:sanity
yarn test
yarn typecheck
```

## V0.2：Agent 笼子 / MCP / 便携版

### 七道检测（D38）

agent 的输出只能是 `Patch`（整文件写入）。平台依次执行：
**①结构 → ②范围 → ③机制 → ④依赖 → ⑤类型 → ⑥运行 → ⑦测试**。
前四道是纯机器判定；⑤–⑦在隔离副本上真跑（真 `tsc`、真浏览器/静态服务、真测试命令）。
全过才 `work.apply`；任一道不过则停在原地、项目文件不变，事件流记录

- `cage.check { id, name, ok, detail }`（每道一条）
- `cage.passed` / `cage.blocked`
- `ai.patch.applied { files, fileCount, checkpointSeq, checks }`

①结构不过会带 `PATCH_EXAMPLE` 重试，最多 3 次。

### 把 daemon 注册为 hermes 的 MCP server（D21）

daemon 在 `POST /mcp` 提供 Streamable HTTP MCP（JSON-RPC 2.0），
与 `/api/rpc` 共用同一套守卫（`assertWithin` / proc 白名单 / `X-GM-Token`）。
在 hermes 的 `config.yaml` 里加：

```yaml
mcp_servers:
  gamemagic:
    url: "http://127.0.0.1:43100/mcp"
```

请求需带 `X-GM-Token`（见 `.gamemagic/runtime/token`）。暴露的安全子集：
`fs_read` / `fs_list` / `fs_write` / `work_create` / `work_diff` / `work_apply` /
`state_undo` / `state_redo` / `deploy_run` / `game_run` / `game_stop`。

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
