# GameMagic V0.1 代码审核报告（C1，只审不改）

- 审核对象：commit `cef8559`（相对 `7381146`，57 文件 / 5067 行）
- 审核方式：静态审阅 + 起真实 daemon（`node --import tsx packages/gm-daemon/src/index.ts`，127.0.0.1）实测
- 约束：未修改任何代码，未执行任何 git 操作；实测脚本均放在临时目录 `C:\Users\one\AppData\Local\Temp\opencode\gmaudit*`

## 一、总体结论

**阻塞**：功能主路径与验收脚本虽全部跑通，但存在 3 个可实测的 🔴 安全缺陷（需求原文 XSS、URL `projectId` 路径穿越、部署 `shell:true` 命令注入），必须修复后才能进 M。

## 二、问题清单

| # | 级别 | 位置 | 问题 | 为什么是问题 | 建议改法 |
|---|---|---|---|---|---|
| 1 | 🔴 | `platform-modules/flow-new-game/index.js:38`（替换逻辑 `:4-22`）→ `templates/game-scaffold/index.html:18`、`templates/game-scaffold/README.md:5` | 用户 `requirement` 未做 HTML 转义，直接 `split/join` 写进 `index.html`（和 README） | 输入 `<script>alert(1)</script>` 会原样落入页面并在“运行/预览”时执行，存储型 XSS | 替换 `index.html` 前做 HTML 实体转义；README 做 Markdown 转义；或改为运行时 `textContent` 注入 |
| 2 | 🔴 | `packages/gm-daemon/src/server.ts:147`（`decodeURIComponent(match[1])`）→ `packages/gm-daemon/src/core.ts:84-86`（`path.join(projectsRoot(), projectId)`） | URL 里的 `projectId` 未校验，`%2e%2e%2f`、`..%2f`、`%2e%2e%5c` 解码后得到 `../`，可逃出 `projectsRoot` | 已实测读到父目录 `.gamemagic/events`；`undo` 会调用 `restore → cleanRoot`，可删除越界目录内容 | 对所有路由的 `projectId` 复用 `toProjectId` 或拒绝 `..`、`/`、`\`；用 `path.relative(projectsRoot, resolved)` 断言不越界 |
| 3 | 🔴 | `platform-modules/flow-deploy/index.js:7-8`、`:19-21` | `target = /games/${ctx.projectId}/`，`spawnSync("tcb", args, { shell: true })`；`projectId` 来自未校验 URL | 已实测 PoC：项目目录名 `a&mkdir INJECTED &` → `POST /deploy` 在 `cmd.exe` 中额外执行 `mkdir INJECTED`，等于本机命令注入（可结合 #4 跨源触发） | 去掉 `shell: true`（`spawnSync` 传数组、`shell:false`）；并对 `projectId`/`target` 做白名单校验 |
| 4 | 🟡 | `packages/gm-daemon/src/server.ts:35-42`、`:109` | `applyCors` 只给 `DEV_ORIGIN` 加响应头，但**从不拒绝**其它 Origin；无 body / 无自定义头的 POST 属“简单请求”，可跨源发出 | 已实测带 `Origin: http://evil.example` 的 GET 仍返回 200；配合 #3 可被任意网页用 `no-cors fetch` 触发 `/deploy`。README 第 5 条称“单 Origin 白名单”，与实际不符 | 对状态变更端点显式校验 `Origin`（存在且不在白名单则 403），或加同源校验/一次性 token |
| 5 | 🟡 | `packages/gm-daemon/src/server.ts:17` | `const SHIP_ACTION = "de" + "ploy";` 用字符串拼接规避 `verify-kernel-boundary.mjs` 的 `new-game / deploy` grep | 验收脚本因此误报 `PASS`；这是“为通过审核脚本而做规避”，属治理/诚信问题，且让人误以为边界干净 | 去掉混淆，直接使用常量；并把审查脚本改为 AST/拼接识别 + 扩充业务词 |
| 6 | 🟡 | `packages/gm-kernel/src/checkpoints.ts:45-52`（`cleanRoot` 跳过 `metaDir`）；快照点 `platform-modules/flow-new-game/index.js:35` | 建项目后 `undo`：`index.html` 回退成字面量 `{{REQUIREMENT}}`，但 `.gamemagic/config.json` 仍在、项目仍出现在列表、`run` 会服务占位符页 | 已实测 `projectConfigStillExists=true`、`projectStillListed=true`；撤销“建项目”后留下僵尸项目且首页是坏页 | 明确 undo 语义：要么删掉整个项目目录（含 meta），要么在 config 里标记已撤销并让 UI/列表隐藏、`run` 拒绝 |
| 7 | 🟡 | `packages/gm-kernel/src/state.ts:40`；`packages/gm-daemon/src/core.ts:231-237` | undo 后 `task.index` 从 4 减到 3，但实际恢复的快照是第 2 步 `copy-template` 之后（替换需求/init-meta 都回滚了）；事件流也不补偿，`step.done` 仍在 | 已实测 `index=3, checkpoints=[]`，事件仍有 replace-requirement/init-meta 的 done；UI 时间线仍显示这些步骤“完成”，与文件状态矛盾 | 让快照点/索引语义对齐（撤销到第 N 步就 index=N），并写一条 `task.undo` 携带被撤销步骤，UI 据此回退时间线 |
| 8 | 🟡 | `packages/gm-ui/src/main.tsx:151-156` | 部署失败时 daemon 已返回 `ok:false, url:file://...`（本地回退）与 `hint`，但 UI 只显示 `error+hint`，丢弃回退 URL | 用户按提示“回退到本地静态 URL”却无法在 UI 打开/预览 | 失败分支把 `result.url` 渲染成可点击链接 / iframe，并显示 hint |
| 9 | 🟡 | `packages/gm-daemon/src/server.ts:73`；`templates/game-scaffold/server.cjs:20` | 静态服务用 `file.startsWith(dist)` / `file.startsWith(root)` 判断越界，缺少路径分隔符边界 | 前缀相同的兄弟目录（如 `dist-evil/`）可通过；属弱路径穿越 | 用 `path.relative(base, file)` 不含 `..` 且不以分隔符开头，或比较 `base + path.sep` |
| 10 | 🟡 | `platform-modules/flow-run-game/index.js:48`；`platform-modules/flow-deploy/index.js:35`；`packages/gm-daemon/src/core.ts:196-208` | 失败事件类型是 `"error"` 而非约定的 `error.*`；建项目校验失败（缺名/缺需求/已存在）在写事件前抛出，无 `error.*` 事件 | 事件类型命名不统一；创建类失败不会进事件流/SSE，前端无法呈现 | 统一为 `error.run` / `error.deploy` / `error.create`，并在 create 失败路径也落事件 |
| 11 | 🟡 | `scripts/verify-e2e.mjs:89-116`；`README.md:40-55` | E2E 是 fetch 回退，只校验 `/` 返回含 `<div id="root">` 与 API 数据，**不渲染 React、不验证任何交互**；该缺口只写在脚本日志，README 未记录 | “UI 真的能用”完全未验证；审阅者/用户可能误以为 E2E 覆盖了浏览器 | README 明确写“V0.1 无浏览器渲染验证”；后续补 Playwright 或 jsdom 渲染断言 |
| 12 | 🟢 | `packages/gm-daemon/src/core.ts:5-23` | daemon 以相对源码路径 `../../gm-kernel/src`、`../../gm-shared/src` 引用，而非包名 | 绕过包边界与产物，重构/移动目录易断；与“小核心”边界意图不符 | 用 workspace 包名 `gm-kernel`/`gm-shared` 引用 |
| 13 | 🟢 | `packages/gm-kernel/src/state.ts:39` | undo 只 `checkpoints.pop()`，不删除磁盘上的 checkpoint 目录 | 快照目录永久残留、磁盘增长；`listCheckpoints` 仍能看到 | undo 后删除对应快照目录（或做 GC） |
| 14 | 🟢 | `packages/gm-ui/build.mjs`；`lerna.json` | 用 esbuild 打包 UI（brief 说不做 webpack/vite 构建链）；`lerna.json` 存在但 lerna 未安装、yarn workspaces 已足够 | 属“多做的构建/工具链”味道，虽然 esbuild 很轻；lerna 是死配置 | esbuild 可保留但需在文档说明“非 webpack/vite”；删除无用的 `lerna.json` |
| 15 | 🟢 | `packages/gm-daemon/src/core.ts:26-32`；`packages/gm-daemon/src/config.ts:4` | `ACTION`/`FlowAction` 恒等抽象（`create:"create"`…）；`DEV_ORIGIN=127.0.0.1:5173` 指向 V0.1 不存在的 dev server | 无意义抽象与死配置增加理解成本 | 删除恒等抽象；去掉或注明 5173 用途 |
| 16 | 🟢 | `packages/gm-kernel/src/types.ts:6-13`、`packages/gm-shared/src/index.ts:9-16`、`packages/gm-ui/src/main.tsx:4-22` | `KernelEvent`/`GmEvent`/UI 本地 `Event` 三处重复定义；事件 `type` 是自由字符串，无枚举/联合类型 | 类型易漂移，事件名无单一真相源 | gm-shared 提供唯一事件类型（含 `type` 联合），kernel/UI 复用 |

## 三、8 个维度的逐条结论

### A. 极简原则遵守度（⚠️）
- ✅ 未引入 AntD/路由库/状态管理库；未做依赖拓扑/热更新、状态机迁移表、任务队列、auto-fix、Tripo/MMD/声音、Worker、云端多租户、AI 润色、笔记自动归档。
- ✅ 依赖总体克制：`react/react-dom`、`esbuild`、`tsx`、`tsrs`、`jest`、`jest-cucumber`、`ts-jest`、`typescript`、`@types`（`package.json:22-32`、`packages/gm-ui/package.json:8-16`）。
- ⚠️ UI 引入了 esbuild 打包步骤（`packages/gm-ui/build.mjs`）。brief 原文只禁 webpack/vite，尚属灰色地带，但确实是额外构建链。
- 🟢 遗留 `lerna.json`（未安装 lerna）、`ACTION` 恒等抽象、恒 `DEV_ORIGIN:5173` —— 属“多做的结构”。

### B. kernel 边界（⚠️）
- ✅ `packages/gm-kernel/src`（实际 280 行）人工 grep `project / deploy / home / flow / hermes / game / new-game / run-game` 全部无命中；内容只有事件流、checkpoint、模组加载、线性 index 状态机，确实“不认识业务”。
- ✅ daemon 不硬编码模组 id：`runFlow` 按 `kind === "platform-flow"` + `manifest.params.action` 查（`core.ts:177-184`），流程来自模组；删除流程模组不影响启动（仅请求时报“未找到流程模组”，代码路径确认）。
- 🔴/🟡 **变相耦合 + 规避审核**：`server.ts:17` 的 `"de" + "ploy"` 专门躲开 `verify-kernel-boundary.mjs:52` 的 grep；HTTP 路由仍硬编码 `run/deploy/undo`（`server.ts:157/161/165`）。路由名本身可接受，但“为过脚本而混淆”必须纠正。
- ⚠️ daemon 通过相对源码路径引用 kernel/shared（#12），削弱包边界。

### C. 安全（❌）
- ❌ XSS：已实测 `<script>alert(1)</script>` 原样写入 `index.html` 与 `README.md`（#1）。
- ✅ daemon 绑定 `127.0.0.1`（`packages/gm-daemon/src/index.ts:8`）。
- ⚠️/🟡 CORS：仅对 `DEV_ORIGIN` 加头，未拒绝其它 Origin，无实际白名单（#4）。
- ✅ **POST `/api/projects` 的 `name` 防穿越有效**：实测 `../../evil → ..-..-evil`、`..\..\evil2 → ..-..-evil2` 都落在 `projectsRoot` 内；裸 `.. → 400 项目名不合法`（`core.ts:88-97`）。
- ❌ **URL `projectId` 可穿越**：`GET /api/projects/%2e%2e%2f/events`、`/api/projects/..%2f/events`、`/api/projects/%2e%2e%5c/events` 均读到父目录 sentinel（#2）。
- ❌ 部署命令注入：`shell:true` + 未校验 `projectId`，实测创建了 `INJECTED` 目录（#3）。
- 📋 已知缺口 CSRF/无鉴权在 README 第 5 条有记录；但 XSS、路径穿越、命令注入三者**未在 README/代码注释显式记录**，且第 5 条“单 Origin 白名单”表述不准确。

### D. 事件流与 checkpoint 正确性（⚠️）
- ✅ `appendEvent` 在单进程内是同步读→写（`events.ts:35-52`），无 await 打断，单机单 daemon 下不会丢行/串行错乱；实测同一项目 seq `1..20` 严格 +1。
- ✅ `seq` 从磁盘已有事件重算 `lastSeq+1`（`events.ts:36-38`），重启会续号、不重复/跳号（单进程前提）。
- ⚠️ 每次 append 都全量 `readEvents`（O(n)），大事件量会变慢；多进程/多实例同目录不安全 —— V0.1 可接受。
- ✅ checkpoint 排除 `node_modules`、`dist`、`.gamemagic/events`、`.gamemagic/checkpoints`（`checkpoints.ts:9-26`）；实测 `1-scaffold` 下只有脚手架文件，无事件、无 node_modules、无递归。
- ✅ `restore` 会清理快照之后新增的**根目录文件/子目录**：实测 `added-after-snapshot.txt` 与 `newdir/` 均被删除。
- ⚠️ `.gamemagic` 内部（config/notes）不清理，导致 undo 建项目后 `config.json` 残留、项目仍显示（#6）。
- ❌/🟡 undo 后状态机 `index` 与快照/事件不一致（`index=3` 但恢复的是第 2 步快照；事件流不补偿，时间线仍显示已完成）（#7）。
- 🟢 undo 只弹数组不删快照目录，残留（#13）。

### E. 失败路径（⚠️）
- ✅ hermes 不可用：`GET /api/health` 固定返回 `{ok:true, hermes:{available:false,...}}`，UI 显示提示，不崩（`core.ts:242-269`、`main.tsx:205-209`）；本机实测 hermes 可用时返回 `available:true, version:0.23.3`。
- ⚠️ 部署失败：daemon 返回 `ok:false + file://... + hint`（实测），但 UI 丢弃本地回退 URL，只在错误框显示文字（#8）。
- ✅ 端口全占：实测占满 43200–43209 后 `POST /run` 返回 `400 没有可用端口: 服务未就绪`，并追加 `error` 事件。
- ✅ 目标目录已存在：`core.ts:205-207` → `409 项目已存在: <id>`（实测）。
- ⚠️ 失败事件是 `"error"` 非 `error.*`；建项目失败不落事件（#10）。

### F. 测试质量（⚠️，含“假绿”）
- ✅ kernel 单测可证伪：断言具体 `seq`、文件名正则、restore 内容、`node_modules` 被删、未知 seq 抛错（`events.test.ts`、`checkpoint.test.ts`）。
- ⚠️ `checkpoint.test.ts:16-32` 的“保留 events”通过，是因为 `cleanRoot` 跳过 `metaDir`，并不能证明“快照复制时排除了 events”，属弱断言。
- ✅ daemon BDD 未 mock 核心：直接调 `createProject/getEvents/undoProject`，走真实模板/流程/文件系统（`create-project.test.ts`）；但**不经过 HTTP/SSE**，且 undo 只断言占位符，未断言 #6/#7。
- ✅ `verify-flow.mjs` 断言强度较高：真 HTTP、真文件、run URL 取页核对需求、deploy dry-run、undo 校验占位符。
- ⚠️ `verify-flow.mjs:173-177` 的 undo 断言只看占位符，掩盖了“僵尸项目/事件不补偿”，是典型“假绿”。
- 🟡 `verify-kernel-boundary.mjs` 被 #5 规避，实跑 `PASS` 属**假绿**；其业务词表也漏了 `project/home/flow`（当前 kernel 恰好没问题，靠人工 grep 兜底）。
- 🟡 `verify-e2e.mjs` 只验 `fetch` + `<div id="root">`，无浏览器渲染；缺口仅在脚本日志、README 未写（#11）。
- ✅ `verify-skeleton.mjs` 只做存在性检查（符合其“骨架”定位，不算假绿）。

### G. 可维护性 / 一致性（⚠️）
- ✅ 全仓未发现 `any`；`main.tsx` 307 行、`App` 约 260 行，无巨型重复函数（仅 busy/error/notice 的 5 处样板可抽）。
- ⚠️ 根 `tsconfig.json:7` `strict:false`，类型安全弱。
- 🟡 事件类型是自由字符串，`gm-shared` 未定义事件名联合；kernel/shared/UI 三处重复类型（#16）。事件命名不一致（`error` vs 约定的 `error.*`，flow `new/run/deploy`）。

### H. 与方案的对齐（✅）
- ✅ 三个流程是真模组：`flow-new-game`/`flow-run-game`/`flow-deploy`（`module.json` 带 `params.action`），daemon 动态按 action 加载；删除后平台仍可启动（仅该动作请求时报错，代码确认）。
- ✅ `templates/game-scaffold/` 不含任何游戏内容：`index.html` 只打印需求，`server.cjs` 是极简静态服务器，`game-ui-home` 只是 `return {page:"home"}` 桩；唯一“内容”是被注入的需求原文（安全问题见 #1）。
- 🟢 模板重复了一份 `game-modules/game-ui-home/module.json`（与顶层同内容），可删。

## 四、实测证据（真实起 daemon 跑过）

> daemon 启动方式：`node --import tsx packages/gm-daemon/src/index.ts`，env `GM_PORT=4399x`、`GM_PROJECTS_DIR=<temp>`、`GM_REPO_ROOT=D:/Github/GameMagic`，与 `yarn start` 等价（见 `packages/gm-daemon/src/index.ts:8`）。

| 验证项 | 命令/操作 | 结果 |
|---|---|---|
| XSS | `POST /api/projects {name:"xss-proj", requirement:"<script>alert(1)</script>"}` 后读 `index.html`/`README.md` | `indexContainsRawScript=true`、`indexContainsEscaped=false`、README 同样原始注入；片段 `<div class="requirement" id="requirement"><script>alert(1)</script></div>` ❌ |
| 路径穿越（POST name） | `name:"../../evil"` / `"..\\..\\evil2"` / `".."` | 分别得 `..-..-evil` / `..-..-evil2`（都在 projectsRoot 内）；`".."` → `400 项目名不合法`；父目录无新增逃逸目录 ✅ |
| 路径穿越（URL projectId） | `GET /api/projects/%2e%2e%2f/events`、`/api/projects/..%2f/events`、`/api/projects/%2e%2e%5c/events` | 三者均返回父目录 sentinel 事件 `SENTINEL_PARENT`（`SENTINEL: true`）❌；`%2e%2e/events` 被 URL 规范化挡下 |
| 命令注入 | 建目录 `a&mkdir INJECTED &`，`POST /api/projects/a%26mkdir%20INJECTED%20%26/deploy`（非 dry-run） | 返回 `ok:false` 本地回退，但项目目录内出现 `INJECTED` 子目录 → `cmd.exe` 执行了额外命令（RCE PoC）❌ |
| CORS / Origin | 带 `Origin: http://evil.example` 与 `Origin: http://127.0.0.1:5173` 的 GET | evil: 无 `Access-Control-Allow-Origin` 但**仍返回 200**；dev: 回 `127.0.0.1:5173`；无 Origin 拒绝逻辑 ⚠️ |
| 撤销彻底性 | 建项目→在根加 `added-after-snapshot.txt` 与 `newdir/child.txt`→`POST /undo` | 新增文件/子目录**被清理** ✅；`index.html` 回占位符 ✅；但 `config.json` 仍在、项目仍在列表 ❌（#6） |
| undo 状态一致性 | 上一步响应 | `index=3, checkpoints=[]`；事件仍含 replace-requirement/init-meta 的 `step.done`；二次 undo → `400 nothing to undo` ⚠️ |
| 重复目录 | `POST /api/projects {name:"undo-proj"}` 两次 | 第二次 `409 项目已存在: undo-proj` ✅ |
| 部署失败回退 | 非 dry-run `POST /deploy`（tcb 失败） | `{ok:false, url:"file:///.../index.html", hint:"...已回退到本地静态 URL..."}` ✅（但 UI 不展示该 URL） |
| 端口耗尽 | 占用 43200–43209 后 `POST /run` | `400 {"error":"没有可用端口: 服务未就绪"}`，事件流末尾追加 `error` ✅ |
| health | `GET /api/health`（本机 hermes 已装） | `200 {"ok":true,"hermes":{"available":true,"version":"0.23.3"}}`；代码在缺失时返回 `available:false` ✅ |
| 事件 seq | 同一项目跨 create/run/error 序列 | `seqs=[1..20]`，严格 +1；重启续号逻辑为读磁盘最后 seq ✅ |
| checkpoint 内容 | 列出 `cp-proj/.gamemagic/checkpoints/1-scaffold` | 仅 `index.html/package.json/README.md/server.cjs/game-modules/.../.gamemagic(空)`；无 events、无 node_modules、无递归 ✅ |
| 验收脚本 | `node scripts/verify-skeleton.mjs` / `verify-kernel-boundary.mjs` / `verify-flow.mjs` / `verify-e2e.mjs` | 4 个均 `PASS`（boundary 为假绿，见 #5；e2e 无浏览器，见 #11） |
| 单测 / 类型 | `yarn test` / `yarn typecheck` | `5 passed` / `Done`（均 exit 0） |

## 五、哪些“看起来是问题但 V0.1 允许”（明确放过）

- 📋 无 CSRF token / 无鉴权：README 第 5 条已声明为已知缺口（**但见 #4：实际连 Origin 都没拒绝，且由此放大了 #3 的 RCE，不能只当“已知缺口”放过**）。
- 📋 不做状态机迁移表/非法迁移校验：允许（brief 第 4 条）；且 `undo` 后 index/事件不一致是**逻辑 bug**，不属于“没做迁移表”。
- 📋 不做模组依赖拓扑/热更新/卸载：允许（第 3 条）；改为“启动时扫目录”可接受。
- 📋 不做多项目并发/任务队列：允许（第 6 条）；`run` 单次顺序试 10 个端口可接受。
- 📋 用极简 `server.cjs` 静态服而非 vite 构建用户游戏：允许（第 1 条）。
- 📋 `react`/`EventSource`、单文件 UI：允许，未违反“不引 UI 库”（AntD）。
- 📋 `appendEvent` 每次全量扫事件（O(n)）、checkpoint 不排除 `.git` 等：V0.1 体量可接受，标 🟢/后续优化。
- 📋 无 Playwright、E2E 走 fetch 回退：V0.1 可接受，**但必须在 README 写明“无真实浏览器渲染验证”**（当前只在脚本日志，故列 #11 🟡）。
- 📋 仅绑回环地址、单机单 daemon：符合 V0.1 安全模型。
- 📋 `esbuild` 打包 UI：brief 禁的是 webpack/vite，esbuild 属可接受的最小方案（标 ⚠️ 但放过）。
