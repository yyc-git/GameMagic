# GameMagic V0.2 — 代码审核（C1 首审）报告

> 仓：`D:/Github/GameMagic` · commit `1da9697` · 117 files / +10418 −1986
> 标准源：`rules/workflow-rules.md` + `rules/test-standards.md`（已亲自通读，含 G45/G61/G63/G65/G76/G83/G84/G95 等增量条款）
> 纪律：**只审不改**。本报告未修改任何源码/测试/git。

---

## 🔴 复核命令字面结果（本文引用的硬证据）

```
$ node --import tsx scripts/verify-kernel-boundary.ts
FAIL boundary: 6 violation(s)
 - packages\gm-daemon\src\mcp.ts:27 daemon business flow literal: const DEPLOY_ENV_ID = "meta3d-local-9gacdhjl439cff76"
 - packages\gm-daemon\src\mcp.ts:157 daemon business flow literal: name: "deploy_run",
 - packages\gm-daemon\src\mcp.ts:158 daemon business flow literal: description: "Deploy the project to the configured ..."
 - packages\gm-daemon\src\mcp.ts:174 daemon business flow literal: args: [entry, "hosting", "deploy", ".", target, "-e", DEPLOY_ENV_ID],
 - packages\gm-daemon\src\mcp.ts:180 daemon business flow literal: emitEvent(projectId, "deploy.done", ...)
 - packages\gm-daemon\src\mcp.ts:184 daemon business flow literal: url: ok ? `https://${DEPLOY_ENV_ID}...`
EXIT=1
```

- `cageAndApply` / `RPC.work.cageApply` 的调用点只有 `rpc.ts:383-384`（dispatch）与 `cage.steps.ts`（测试）→ **生产链路无任何消费者**。
- 生产 apply 路径：`App.tsx:361 → flow-ai-edit apply → flow-ai-edit/src/index.ts:75 RPC.work.apply`；MCP：`mcp.ts:138 work_apply → RPC.work.apply`。**两条都绕过笼子**。
- `dist/`（`templates/game-scaffold/dist/server.js`、`platform-modules/*/dist/...`、`packages/gm-ui/dist/`）本地存在但 `git ls-files` 为空（被 `.gitignore` 忽略）→ 测试依赖未跟踪产物。

---

## 一、测试质量审核（第 0 条）

### 逐文件结论

| 文件 | 可证伪 | 终态 | skip/only | 真链/mock | 红过 | 结论 |
|---|---|---|---|---|---|---|
| `gm-daemon/test/agent.test.ts` | 部分 | 是（source/version/available） | 无 | 真链（真 server + 真探测 + stub 可执行版本号） | 删 `versionAtLeast` 分支会红 | 🟡 缺口：**没有区分「语义版本 vs 字符串比较」的用例**（只测 0.0.1/0.23.4，字符串比较也能过；缺 0.9.0 vs min 0.20.0 → `agent/src/index.ts:47-56` 的核心语义未被锁） |
| `gm-daemon/test/ai-edit-flow.test.ts` | — | — | 无 | — | — | wrapper（`import "./ai-edit-flow.steps"`），无可审内容 |
| `gm-daemon/test/ai-edit-flow.steps.ts` | 是 | 是（文件哈希回滚、真实起 server 读正文、sessionId） | 无 | 真链（真 daemon + 真 HTTP + 真 spawn 模板 server）；hermes/tcb 为外部依赖 stub（允许） | 删 work.apply 回滚/防越界分支会红 | ✅ 强；🟢 `:72` `GM_HERMES_LIVE==="1" ? "full" : "full"` 三元两侧相同（死代码） |
| `gm-daemon/test/cage.test.ts` | — | — | 无 | — | — | wrapper |
| `gm-daemon/test/cage.steps.ts` | 是 | 是（项目文件未变/内容 world/事件流） | 无 | 真链（真 runCage/cageAndApply） | 删某道 check 会红 | 🟡 **只直调 `runCage/cageAndApply`，从未验证生产 apply 路径会经过笼子**（见问题 #2）；S7 变体（大小写/`./a/../b`/空 files/重复 path）未测；⑦「有 scenario + 有 test 脚本」真执行路径未测（overlay 不含 node_modules，见 #11） |
| `gm-daemon/test/create-project.test.ts` | — | — | 无 | — | — | wrapper |
| `gm-daemon/test/create-project.steps.ts` | 是 | 是（index.html 回退、项目不在列表、undo 事件） | 无 | 真链（legacy `createProject/undoProject`，`GM_ARCH=v01`） | 删撤销/revoke 会红 | ✅（仅覆盖 v01 legacy 路径，v02 走 flow-new-game，已由 ai-edit/deploy 覆盖） |
| `gm-daemon/test/create-errors.test.ts` | 是 | 是（error.create 事件 + 不列项目） | 无 | 真链 | 会红 | ✅ |
| `gm-daemon/test/deploy-cli.test.ts` | 弱 | 否（timeout 分支直接 return 无断言） | 无 | 真 tcb（环境依赖） | 环境无 tcb 直接 throw | 🟡 `:18-22` 超时即 pass（未断言任何东西）；`:8-10` 无 tcb 即失败 → **非 hermetic 环境测试** |
| `gm-daemon/test/deploy-credentials.test.ts` | — | — | 无 | — | — | wrapper |
| `gm-daemon/test/deploy-credentials.steps.ts` | 是 | 是（method/logins 调用次数/event 不含 key/URL） | 无 | 真链 + tcb stub（外部依赖，允许） | 删 redact/缓存会红 | ✅ 强；🟡 未测「失败 hint 不含 secretKey 真值」（只测了 id 长度 hint 不含 shortId） |
| `gm-daemon/test/mcp.test.ts` | 是 | 是（fs_read 内容/越界 E_FS_ESCAPE/401） | 无 | 真链（真 /mcp HTTP） | 会红 | 🟡 **未测 MCP `work_apply`/`fs_write` 直写项目根绕过笼子**（见 #2/#3）；未测 /mcp Origin |
| `gm-daemon/test/module-loading.steps.ts` | 部分 | 部分 | 无 | **场景名「用户用 Chromium 打开平台首页」但实际只 `fetch` + 伪造 `globalThis.window`** | — | 🟡 `:246-283` **假浏览器**（未起 Chromium）；`:182` `expect(bundleText).toContain("activate")` 是**源码/文本断言**（T3 红线，虽为 dist 产物勉强豁免但无运行时价值）；`:267` 污染 `globalThis.window` 未清理（跨套件污染） |
| `gm-daemon/test/rpc.test.ts` | — | — | 无 | — | — | wrapper |
| `gm-daemon/test/rpc.steps.ts` | 是 | 是（文件真实存在/错误码/methods 集） | 无 | 真链（真 HTTP） | 会红 | ✅ 强；🟡 proc 白名单只断言「非 E_SPAWN_DENIED」，未断言真正执行成功；**未测 `node -e` 任意代码**（#7） |
| `gm-daemon/test/rpc-security.test.ts` | 是 | 是（401/403/越界） | 无 | 真链 | 会红 | 🟡 `:109-128` `daemon source contains no shell:true` 是**读源码正则断言**（T3）；且**漏检** `cage.ts:468` 的 `shell: process.platform==="win32"`（非字面量 true，实际 win 下真开 shell） |
| `gm-daemon/test/security.test.ts` | 是 | 部分 | 无 | 真链（v01） | 会红 | ✅ 大致；🟡 `:127-146` 注入检测「INJECTED 不在 workDir」但注入若发生会落在 cwd，**断言目录错位**（真防线是 `rejects.toThrow`） |
| `gm-kernel/test/checkpoint.test.ts` | 是 | 是（文件回滚、保留事件） | 无 | 真链 | 会红 | 🟡 **完全没测 MAX_CHECKPOINTS=50 上限与归档**（`checkpoints.ts:5,96-108` 的核心行为无断言） |
| `gm-kernel/test/events.test.ts` | 是 | 是（seq 递增/日文件） | 无 | 真链 | 会红 | ✅ |
| `gm-kernel/test/state.steps.ts` | 是 | 是（文件哈希对齐快照、cursor） | 无 | 真链（kernel undo/redo） | 删 kernel 分支会红 | 🟡 **消费端未锁定**：`undoWithEvent/redoWithEvent`（`:117-138`）在测试里**复刻了 `rpc.ts:250-304 stateUndo/stateRedo 的 revoke 逻辑**；删掉生产 `config.revoked=true` 该测试仍绿。且未测 `truncateRedo` 的孤儿快照清理（#12） |
| `gm-kernel/test/state.test.ts` | — | — | 无 | — | — | wrapper |
| `gm-protocol/test/normalize-trace.test.ts` | 是 | 是（阶段序列/confidence/合并） | 无 | 纯函数（真实导入） | 会红 | ✅ 主体强；🟡 `:94-104` `source stays free of fs/http/DOM imports` 是**读源码正则断言**（T3），应以架构脚本替代 |
| `gm-ui/test/ui-states.test.tsx` | — | — | 无 | — | — | wrapper |
| `gm-ui/test/ui-states.steps.tsx` | 部分 | 部分（快照/文案/禁用态） | 无 | 真实组件渲染（jsdom） | — | 🟡 多处 **vacuous given**：`:99-101/:145-147/:170-172/:203-205/:271-273/:294-298/:322-326` 的 given 只是 `expect(局部常量)`（Gherkin given 禁断言）；`:320-340`「快照文件存在」是**文件存在性 + 读快照文本**断言（非行为）；未测 App 的 RPC 错误处理/XSS/状态一致性 |
| `e2e/smoke.spec.ts` | 是 | 是（iframe 正文、undo/redo、bundle 200） | 无 | 真浏览器（Playwright） | 会红 | ✅（不在 `yarn test` 内，属 `test:e2e`） |

**Feature 文件**（`笔记/项目文档/changes/2026-12-08-v02-arch/specs/*.feature` + `gm-daemon/test/*.feature`）：`ai-edit-flow` / `deploy-credentials` / `module-loading` / `rpc-primitives` / `ui-states` / `undo-redo` / `cage` / `create-project` 共 8 个；每条 Scenario 都有 Given/When/Then 且被 steps 引用（`spec-sanity-check.ts` 会校）。**但** `spec-sanity-check.ts:123-134` 的 banned 只匹配 `expect(true)`/`skip`/`todo`，抓不到上表所有 `expect(局部常量).toBe(true)` 这类**伪 given**。

**第 0 条结论：不合格。** 主因三条：① `state.steps.ts` 在测试内复刻生产 revoke 逻辑（消费端未锁，删生产代码仍绿）；② cage 只在单测里验证、**生产 apply 路径根本不经过它**（测试给了「笼子有效」的假安全感）；③ UI 用例存在 vacuous given + 快照存在性断言，且未覆盖 App/RPC/XSS。

---

## 二、问题清单（按级别）

| # | 级别 | 类别 | 文件:行 | 问题 | 为什么是问题 | 建议 |
|---|---|---|---|---|---|---|
| 1 | 🔴 | 架构-A1/A2 | `gm-daemon/src/mcp.ts:27,157,158,174,180,184` | daemon 内硬编码 deploy 业务流（`deploy_run` 工具、`DEPLOY_ENV_ID`、hosting deploy 参数） | `verify-kernel-boundary.ts` **exit 1**；与「流程只存在于 platform-modules」冲突，且与 `flow-deploy/src/index.ts:37` 重复实现 | 删除 MCP 的 deploy/game_run/game_stop 流程工具，或改为调用平台模块；把 `DEPLOY_ENV_ID` 移到模组/配置 |
| 2 | 🔴 | 安全-S7 | `flow-ai-edit/src/index.ts:75`、`App.tsx:361`、`rpc.ts:383-384` | **生产 apply 路径绕过七道笼子**：UI 的 AI 应用走 `RPC.work.apply`，而笼子 `cageAndApply` 只挂在 `RPC.work.cageApply`，全仓无生产消费者 | 用户/AI 点「应用」时**七道检测一次都不跑** → S7 不是「构造 patch 绕过」，是普通路径就绕过 | 让 `flow-ai-edit.apply` 组装 `CageSpec+Patch` 调 `RPC.work.cageApply`；`work.apply` 增加「必须携带 cage 通过凭证」或从公开 RPC 移除 |
| 3 | 🔴 | 安全-S6 | `mcp.ts:73-95`（`fs_write`）、`mcp.ts:125-143`（`work_apply`） | MCP 暴露 `fs_write` 可直写 `root:"project"` 真项目；`work_apply` 直推真项目；二者都无笼子 | 只要拿到 token（hermes 作为 MCP client），agent 就能**直接改真项目**并跳过 work 隔离/快照/七道检测 → 存在「只走 MCP 才有的后门」 | MCP 的写面收敛到 work 根 + 强制 `cageApply`；`project` 根对 MCP 只读 |
| 4 | 🔴 | 安全-S5 | `server.ts:44-50`、`server.ts:295-307` | `originAllowed` 只要 `Origin === http://<Host>` 即放行；`/api/session` 在该条件下直接发 token | DNS rebinding（攻击者域名解析到 127.0.0.1，Host/Origin 均为攻击者域名）可**拿到 token**，随后 RPC 全开（含 `proc.exec`） | 只允许 loopback 主机名（`127.0.0.1`/`localhost`/`[::1]`）与 `DEV_ORIGIN`；`/api/session` 增加一次性挑战/仅同源 UI |
| 5 | 🔴 | 安全-S3 | `hermes.ts:247-252`、`proc.ts:51-61` | 给 hermes（模型进程）/proc 子进程传 `{...process.env}`（含 `GM_TCB_API_KEY/ID`、`GM_TEO_CREDENTIALS`） | 凭据泄露给「被笼子约束的不受信执行体」，笼子语义被环境变量击穿 | 白名单化子进程 env，剔除 `*SECRET*/*KEY*/*TOKEN*`；hermes 只保留必要变量 |
| 6 | 🟡 | 安全-S2 | `proc.ts:20,24-45` | 白名单含 `node` 且 `args` 不限制 → `proc.exec {cmd:"node",args:["-e","<任意代码>"]}` = 任意代码执行 | 「进程白名单」形同虚设；配合 #4 的 token 即本机 RCE | 对 `node` 只允许固定脚本白名单/禁用 `-e`；或 `proc.exec` 不对外开放 |
| 7 | 🟡 | 安全-S7 | `cage.ts:462-469` | 第⑦道 `spawnSync(npm,["test"],{shell: win32})` 执行 overlay 里的 `package.json#scripts.test` | 若 scope 允许改 `package.json`，agent 可写恶意 test 脚本 → **笼子内 RCE**；且 win 下 `shell:true`（`rpc-security` 正则漏检） | `npm test` 限定脚本/参数，禁用 shell，或把 #7 放到受控 runner |
| 8 | 🟡 | 逻辑-Bug | `cage.ts:545-559` + `cage.ts:187-200` | overlay 复制项目时**跳过 node_modules**，第⑦道却在 overlay 跑 `npm test` | 真实「有 specs + 有 test 脚本」的项目在笼子里几乎必然 #7 失败（找不到 jest）→ 该道实际不可用；测试从未覆盖该真组合 | overlay 软链/复制 node_modules，或用宿主 jest + `--rootDir` |
| 9 | 🟡 | 内存-M3 | `proc.ts:117,166` | `jobs` Map 只 `set` 从不 `delete`（`procKill` 只置 status）；`chunks` 每 job 最多 2000 条 | 每次 spawn 永久累积 job+chunks+child 引用 → 长跑耗尽内存 | job 退出后延迟删除或按上限淘汰；`procLogs` 无消费方也清理 |
| 10 | 🟡 | 内存-M3 | `checkpoints.ts:96-108` | `capHistory` 把超 50 的旧快照 `rename` 进 `checkpoints-archive`，**归档永不删除** | 归档目录无上限增长（每份是整项目副本） | 归档加二级上限/TTL，或滚动删除 |
| 11 | 🟡 | 逻辑-Bug | `state.ts:42-49` → `checkpoints.ts:133-140` | `truncateRedo` 用 `removeCheckpoint`（只在 `listCheckpoints` 找），**找不到已归档快照** | undo 后再 advance 时，被截断的归档快照成为**永久孤儿**；且 `task.checkpoints`（`state.ts:58`）只增不删、只归档磁盘目录 | `removeCheckpoint` 同时查归档；`task.checkpoints` 也按上限裁剪 |
| 12 | 🟡 | 测试-消费端 | `gm-kernel/test/state.steps.ts:117-138` | 测试自建 `undoWithEvent/redoWithEvent` 复刻 `rpc.ts:250-304` 的 revoke 逻辑 | 删生产 revoke 代码测试仍绿（违反验证有效性 #6）→ 生产 `stateUndo/stateRedo` 未锁 | 改用 `dispatch(RPC.state.undo,…)` 走真实 RPC，再断言 config.revoked |
| 13 | 🟡 | 测试-可复现 | `module-loading.steps.ts:167`、`ai-edit-flow.steps.ts:401-406`；`git ls-files` | 套件依赖未跟踪的 `dist/` 产物（mods bundle、`templates/.../dist/server.js`、gm-ui dist） | 干净 clone 直接 `yarn test` 会失败（缺 dist），但 `test` 无 `pretest` 构建 → **非 hermetic**，bot 的「160 passed」是在已 build 的目录上成立的 | `pretest` 跑 `build:mods && build:templates`，或测试内自建最小 fixture |
| 14 | 🟡 | 架构-权限 | `manifest.ts:83-129`、`App.tsx:82-84` | manifest `permissions` 只做**声明校验**，运行时 `makeRpcClient` 给所有命名空间，**从不按 permissions 拦截** | 声明 `sys.*` 的模组仍可 `fs.write/proc.exec` → 权限体系是装饰 | 在 `ModContext.rpc` 包装层按 manifest.permissions 做调用前校验 |
| 15 | 🟡 | 类型-B6 | `rpc.ts:89-327` | 所有 RPC handler `params: any`，`stateTaskPut` 直接 `params.task as TaskState` 写盘 | 协议已定义强类型却全丢弃；`task.json` 可被任意结构覆盖（无 schema 校验） | 用 `FsReadParams` 等类型 + 运行时校验（zod/手写） |
| 16 | 🟡 | 安全-SSE | `server.ts:281-284,161-175` | `/api/stream` 无 token、无 Origin 校验（仅靠 CORS 响应头） | 本地任意进程可读全部事件（含 prompt、文件路径）；跨源靠浏览器 CORS 兜底 | SSE 也校验 token 或同源 |
| 17 | 🟡 | 编码 | `platform-modules/flow-deploy/module.json:15` | `"label": "���� CloudBase"` 乱码 | 用户可见文案损坏（commit 信息同样乱码），疑似编码流程问题 | 修正为「部署到 CloudBase」并检查序列化链路 |
| 18 | 🟢 | 一致性 | `core.ts:380` vs `rpc.ts:318` | `/api/health` 报 daemon `0.1.0`，`sys.health` 报 `0.2.0` | 同一进程两个版本号 | 统一取 `package.json`/常量 |
| 19 | 🟢 | 语义版本 | `manifest.ts:58-60` | `^` 只比较 major 与 `>=`，`^0.2.3` 会放行 `0.9.0` | 与 semver caret 对 0.x 的语义不符 | 0.x 时 `^` 应锁 minor |
| 20 | 🟢 | 安全-下载 | `gm-agent/src/index.ts:288-302` | `provisionFrom` 的 sha256 校验可选；`extractArchive:255-282` powershell 拼接路径可注入单引号 | 供应链/命令注入风险（当前无公开下载源） | sha256 必填；用参数数组传 powershell |
| 21 | 🟢 | 测试假绿 | `gm-daemon/test/module-loading.steps.ts:246-283` | 场景声称「Chromium 打开」实为 fetch + 假 window | 违反 E2E/场景命名保真；给人「真浏览器覆盖」假象 | 改名或改用 Playwright |
| 22 | 🟢 | 诊断 | `App.tsx:149`、`module-loading.steps.ts:267` | `window.__GM_MOD_HOST__` 全局 + 测试改写 `globalThis.window` 未还原 | B3 精神（全局钩子）与跨套件污染 | 钩子注释说明用途；测试 afterEach 还原 window |

---

## 三、安全专项逐项结论（S1-S7）

- **S1 路径越界 — 覆盖，证据 `paths.ts:62-88`**：拒绝绝对路径、盘符（`^[a-zA-Z]:`）、UNC（`^[\\/]{2}`）、任何 `:`、NUL、`..` 段，并用 `realpathSafe`+`realpathOfNearest` 检测 symlink/junction 越界；`assertProjectId`（`paths.ts:8-25`）拒绝 `[/\\:]`/`..`/控制字符。URL 编码不会在 fs 层被解码（raw 字符串按字面处理），安全。**唯一小缺口**：`cage.ts:296-299`/`templates/.../server.ts:24-27` 的 `decodeURIComponent` 未 try（畸形 `%` 会抛，被外层 catch 成 400/崩溃），非越界。
- **S2 进程白名单 — 部分覆盖**：`proc.ts:24-35` 用 basename 白名单 `node/tcb/hermes`、拒绝含 `/`\`\``..`、`proc.ts:37-45` 强制 `string[]`、`proc.ts:81-89/137` 均 `shell:false`。**但** `node`+任意 `-e` = 任意代码（#6），且 `cage.ts:468` 在 win 下 `shell:true` 跑 `npm test`（#7）。
- **S3 凭据 — 覆盖日志/事件，但有环境泄露**：`tcb.ts:261-273` 用 `redactArgs(args,[key])` 且失败 hint 用 `redactText([key,id])`；`deploy-credentials.steps.ts:196-204` 断言事件不含 key。**但** `hermes.ts:251`/`proc.ts:52` 把整份 `process.env` 传给子进程（#5）。
- **S4 Token — 覆盖**：`token.ts:18` `randomBytes(24)`（CSPRNG）、`token.ts:19` `mode:0o600`、`token.ts:38-41` 长度检查 + `timingSafeEqual`。🟡 Windows 忽略 `mode`；token 写在 `repoRoot/.gamemagic/runtime/token`（`config.ts:48-50`，在仓库内），其他本机用户 Windows 下可读。
- **S5 CORS/Origin — 未覆盖（可绕过）**：`server.ts:44-50` 的 Host 等式即放行 → DNS rebinding 可拿 token（#4）；`/mcp`（`server.ts:263-266`）在 Origin 校验块（`:268-274`）之前 return，**/mcp 无 Origin 校验**（有 token 才可用）；`/api/session` 无 Origin 时也发 token。
- **S6 MCP 复用守卫 — 部分**：`fs_read/list/write` 复用 `dispatch→resolveRef→assertWithin`（越界 `E_FS_ESCAPE` 已测），✓；`tools/call` 用 `stringArg/objectArg` 做基本校验。**但** MCP 额外提供 `fs_write(project)`、`work_apply`、`deploy_run`、`game_run/stop`（`mcp.ts:73-230`），形成 RPC 之外的后门（#3、#1）。
- **S7 笼子绕过 — 可绕过（架构级）**：路径类构造（`..`/绝对/UNC/重复 path/空 files）在 `patch.ts:74-136` + `cage.ts:106-130` 下都 fail-closed（重复 path 由 `validatePatch` 拒绝、空 files 由 `checkScope` 拒绝）；**但**生产 apply 不经笼子（#2）、MCP 可直写真项目（#3）、⑦ 在笼内执行项目自带 `npm test`（#7）。

---

## 四、架构专项（A1-A5）

- **A1 daemon 残留流程词/runFlow — ❌ 不通过**：`verify-kernel-boundary.ts` exit 1，6 处全在新增的 `mcp.ts`（deploy 流 + `DEPLOY_ENV_ID`）。另有 `core.ts:27` **无条件** `import * as legacyFlows`，`createProject/runProject/shipProject`（`core.ts:308,316,327`）始终走 legacy——虽 v02 仅 `handleLegacyRest`（`server.ts:314-317`，`arch()==="v01"`）经 HTTP 可达，但模块始终被加载、函数始终存在，**不是「只在 v01 下可达」**。脚本本身也漏检 `flowRoute`/`legacyFlows`/`game_run`（`daemonFlowWords` 只含 `new-game|run-game|deploy|flow-logic`）。
- **A2 kernel 0 业务词 / 0 模组 import — kernel 本体 ✅**：`verify-kernel-boundary.ts` 的 kernel 段 0 命中（违规只来自 daemon 段）。`gm-kernel/src` 无 `game-modules|platform-modules` import。**但整条命令因 daemon 段 exit 1**，作为「A2 门禁」整体不通过（应视为 A1）。
- **A3 protocol 0 I/O — ✅ 覆盖**：`gm-protocol/src/*` 无 `fs/http/net/child_process/path/document/window` import（`normalize-trace.test.ts:94-104` 也复核）；仅用 `Buffer.byteLength`（`patch.ts:129`）与纯函数，无副作用。
- **A4 模组只依赖 gm-protocol + 浏览器 API — ✅**：`flow-new-game/run-game/deploy/ai-edit`、`game-ui-home` 的 `src/index.ts` 只 import `gm-protocol`；无 daemon 内部文件。🟡 但 permissions 未在运行时强制（#14）。
- **A5 事件类型集中登记 — ✅**：`gm-protocol/src/events.ts:1-29` 定义 union；`emitEvent`/`appendEvent` 的 `type` 受 `GmEventType` 约束；`flow-*` 用 `ctx.append` 实际传入的均在 union 内。`legacy/flows.ts` 的 `ctx.append(type:string)` 未受类型约束（小隐患，非本次新增）。

---

## 五、内存 M1-M7 逐类结论（含性能）

> 本仓为 Node daemon（无 Three/GPU 渲染），按服务器侧资源审。已按 M7 配套对新增/改动文件 grep 容器。

| 类 | 结论 | 证据 |
|---|---|---|
| **M1 谁释放** | 部分 ✓ | DB 句柄均在 `finally` 关闭（`hermes.ts:170-172,199-201,214-216`）；SSE 客户端 `removeSseClient`（`server.ts:171-174`）；子进程 `registerChild` 退出即删（`core.ts:71-73`）。🟡 `fs.createReadStream(...).pipe(res)`（`server.ts:120,158`）在客户端中断时未显式 `destroy`。 |
| **M2 监听/定时器** | ✓（有清理） | SSE `setInterval` 在 `req close` 清理（`server.ts:170-174`）；hermes 超时 `setTimeout` 在 `finish` 清理（`hermes.ts:259-271`）；进程退出事件在 `registerChild` 清理（`core.ts:72`）。 |
| **M3 累积容器只增不减** | ❌ 有 | `proc.ts:117 const jobs = new Map`，`:166 set`，全文件无 `delete`（`procKill:185-201` 只改 status）→ 每 spawn 永久累积；`checkpoints.ts:96-108` 归档目录无上限；`state.ts:58` `task.checkpoints.push` 无裁剪；`events.ts:48-51` 按天写文件无轮转。 |
| **M4 闭包持大对象** | ❌ 有（连带 M3） | `proc.ts:147-155` 的 `capture` 闭包被 `child.on("data")` 持有，job（含 `chunks` 最多 2000 条文本 + child）被 `jobs` Map 永久引用。 |
| **M5 重复注册未去重** | 🟢 轻微 | `mod-host.ts:107-121` 若对同一 mod 多次 `activate`，subscriptions Set 会追加新闭包（load 只清 `loaded/statuses`，不清 `activated/subscriptions`）。 |
| **M6 全局缓存无上限** | ❌ 有 | `proc.ts:117` jobs 无上限（见 M3）；其余有界：`core.ts:372` healthCache 单条 10s、`tcb.ts:234` cache 单条 30min、`tcb.ts:235` inflight 结束即置空。 |
| **M7 worker 累积容器** | N/A | 本次范围内无 `*.worker.ts` / Worker 入口。 |

**性能（P1-P4）**：无渲染热路径（daemon 非每帧）。🟡 `events.ts:35-38` 每次 `appendEvent` 都 `readEvents` 全量读→O(n) 且随事件增长；🟡 `work.ts:68-75` LCS DP 每文件至多 3000×3000≈9M 格；🟡 `checkpoints.ts:110-121` 每次 advance 整项目复制（含 dist），且留 50 份；🟡 `cage.ts:222-231` 每次 cage 整项目复制（含 `.git`，未排除）。均非热路径，不判 🔴。

---

## 六、总体判定

- **阻塞项数：5**（#1 A1/A2 边界失守；#2 笼子未接入生产 apply；#3 MCP 直写真项目/绕过笼子；#4 Origin/Host 等式 + DNS rebinding 拿 token；#5 凭据随 `process.env` 泄露给 hermes/子进程）。另有第 0 条判「测试不合格」（消费端未锁 #12、cage 假覆盖 #2）。
- **是否可进 M 阶段：否。** 必须先闭合：
  1. #1 `verify-kernel-boundary` exit 0（把 deploy/game 流程从 daemon 移出）；
  2. #2 把 `cageApply` 接进 `flow-ai-edit.apply`（或让 `work.apply` 强制要求笼子通过），并有测试证明「删掉笼子→应用变红」；
  3. #3 MCP 写面收敛（work 根 + cageApply），`project` 根对 MCP 只读；
  4. #4 `originAllowed` 只认 loopback/白名单，`/api/session` 不再凭 Host 等式发 token；
  5. #5 子进程 env 白名单化，剔除云凭据；
  6. 第 0 条：#12 改走真实 `dispatch(RPC.state.undo/redo)`、#13 加 `pretest` 构建或自造 fixture、#8/#11 补内核上限/归档/孤儿快照用例。

---

## 七、与 bot 实测不符 / 需补充的事实

- **继承事实 #3（笼子端到端全绿 → apply 成功）**：**只在直接调用 `cageAndApply/runCage` 时成立**（`cage.steps.ts`）。生产 UI 的「应用」走 `flow-ai-edit → work.apply`（`flow-ai-edit/src/index.ts:75`），**不经过笼子**；因此「笼子有效」不能推出「线上 apply 受笼子保护」。
- **继承事实 #4（MCP 越界返回 E_FS_ESCAPE）**：读面成立（已由 `mcp.test.ts` 复核），但 **MCP 的 `work_apply`/`fs_write(project)` 可绕过笼子直写真项目**，bot 未覆盖。
- **继承事实 #1（`yarn test` 160 passed）**：在当前工作区（已 build，`dist/` 存在）成立；但 `dist/` **未被 git 跟踪**且 `test` 无 `pretest` 构建，**干净 clone 直接 `yarn test` 会失败**（module-loading 取 bundle 200、ai-edit-flow 起 `dist/server.js`）。
- **新增硬事实**：`node --import tsx scripts/verify-kernel-boundary.ts` **exit 1**（6 处 mcp.ts）。bot 的继承事实未含此门禁，需补入。

---

## 八、本次不挡（Non-blocking，按 rules 三档）

| 不挡的问题 | 文件:行 | 理由（档位） |
|---|---|---|
| `core.ts` daemon 版本号 0.1.0 与 0.2.0 不一致 | `core.ts:380` | ② 非正确性问题（展示文案），且 v01 `/api/health` 即将退役 |
| `satisfiesRange` 对 `^0.x` 语义偏差 | `manifest.ts:58-60` | ② 当前所有模组 `protocolRange` 均为 `^0.2.0`，未触发；非本次回归 |
| `provisionFrom` sha256 可选 / powershell 路径拼接 | `gm-agent/src/index.ts:255-302` | ② 下载源当前为占位 URL，未启用；记录待 V0.3 |
| UI 未覆盖 App 的 RPC 401 重试路径 | `gm-ui/src/rpc.ts:50-57` | ① 存量（`App.tsx` 本轮新增但 401 重试为 `rpc.ts` 既有逻辑），需补 e2e/组件用例 |
| `e2e/smoke.spec.ts` 未纳入 `yarn test` | `package.json:19-20` | ① 既有分层（e2e 走 `test:e2e`），非本次改动引入 |

> 注：以上均**不在本次 diff 的同一函数体/相邻 5 行内**，符合「存量债位置边界」。

---

## 九、泛化检查（同类清单 + 逐个判定）

| 模式/家族 | 成员（file:line） | 判定 | 理由 |
|---|---|---|---|
| 「读文件失败就降级」守卫 | `cage.ts:78-84`、`rpc.ts:195-201`、`core.ts:123-133`、`hermes.ts:29-45` | 需说明 | 均为「文件不存在/未创建」合法态（配置/DB 尚未生成）→ 允许；但 `readConfig` 解析失败返回 `{}` 会把 `revoked` 弄丢（`isRevoked` 变 false），**建议区分「不存在」与「损坏」** |
| 进程 spawn 入口 | `proc.ts:81,137`、`hermes.ts:247`、`flow-*/index.ts`、`legacy/flows.ts:149,213` | 逐个判 | 已全部 `shell:false`（除 `cage.ts:468` win 下 true、`gm-agent:143` cmd/bat true）；新增代码须沿用 `shell:false` |
| 路径写入口 | `rpc.ts:137-187`、`cage.ts:222-231,605-615`、`work.ts:207-240` | 全部走 `assertWithin` | 无遗漏；但 `workApply` 的 `paths` 过滤在 `assertWithin` 后（`work.ts:197-210`）正确 |
| 「模型输出转真项目」通道 | `flow-ai-edit.apply:75`、`mcp.work_apply:138`、`mcp.fs_write:94`、`cageApply:383` | **需统一到 cageApply** | 前三条绕过笼子（#2/#3），仅 `cageApply` 受控 |
| `emitEvent` 事件类型 | `core.ts`、`cage.ts`、`mcp.ts`、`flow-*` | 全部在 `GmEventType` union | `legacy/flows.ts:21` 的 `append(type:string)` 未受约束，属存量 |
| `console.log` 命中 | `index.ts:8,17`、`gm-ui/build.ts:24` | 允许（启动/构建日志） | 无 `debugger`、无业务逻辑 `console.log`；`App.tsx:149` 为测试钩子非调试 |
