# 复审报告（针对 C1 首审 22 条）

> 仓：`D:/Github/GameMagic` · 修复 commit `d6fbc60`（base `9ba2e64` = C1 首审报告提交）
> 纪律：**只审不改**。本报告未修改任何源码/测试，未做任何 git 写操作。
> 对照源：C1 首审 `audit-report.md`（181 行）+ 修复 brief `.opencode-brief-v02-fix1.md`。
> 说明：本机 `grep`/`rg` 不在 PATH，下列“命令字面结果”用等价的 PowerShell `Select-String` 执行并贴原始输出；`node` 命令为原样执行。

## 一、复审结论

**总判定：有阻塞，不可进 M 阶段。** C1 首审 5 条阻塞中 #1、#4 已真闭合；但 **#2 存在“删除路径整类绕过七道笼子”的新洞**、**#3 的 MCP 写面收敛只在 `/mcp` 这一层生效，同一 token 仍可走 `/api/rpc` 直接 `fs.write(root:"project")`/`fs.copy`/`proc.*` 形成等价后门**、**#5 只修了 `proc`/`hermes.run`，`cage` 的第⑤/⑦道与 `hermes --version`/`core.probeHermes` 仍继承完整 `process.env`（含云凭据）**。第 0 条 4 项里 #12/#13/#11 已闭合，#8 实现改进了但新增用例是弱用例（删掉 node_modules 软链仍可绿）。因此阻塞项编号为 **#2、#3、#5**（另有 #8 测试假绿属质量阻塞，#15/#6 为部分闭合不单列阻塞）。

### 复核命令字面结果（本文硬证据）

```text
$ node --import tsx scripts/verify-kernel-boundary.ts
PASS boundary: kernel 405 lines, no business words, no primitive misuse, no module imports, daemon clean, no obfuscation
EXIT=0

=== cageApply in flow-ai-edit (Select-String -Path platform-modules/flow-ai-edit/src/index.ts -Pattern cageApply)
index.ts:11:  WorkCageApplyResult,
index.ts:84:): Promise<WorkCageApplyResult> {
index.ts:111:  return ctx.rpc.call<WorkCageApplyResult>(RPC.work.cageApply, {

=== E_CAGE_REQUIRED in work.ts (Select-String -Path packages/gm-daemon/src/work.ts -Pattern E_CAGE_REQUIRED)
work.ts:196:    fail("E_CAGE_REQUIRED", "应用补丁必须经过七道笼子且全部通过");

=== process.env in hermes.ts / proc.ts (Select-String ... -Pattern process.env)
hermes.ts:92:process.env.LOCALAPPDATA
hermes.ts:93:? path.join(process.env.LOCALAPPDATA, "hermes", "bin", "hermes.exe")
hermes.ts:95:process.env.USERPROFILE
hermes.ts:96:? path.join(process.env.USERPROFILE, ".local", "bin", "hermes.exe")
hermes.ts:98:process.env.APPDATA ? path.join(process.env.APPDATA, "hermes", "bin", "hermes.exe") : ""
hermes.ts:116:const entry = process.env.GM_HERMES_ENTRY;
（注：这 6 处均为 daemon 自身“找路径”读取，不是传给子进程；真正的 spawn env 在 hermes.ts:254 用 sanitizeChildEnv()。故 `grep -v sanitize` 字面不为 0，但“裸传子进程”为 0。）

=== originAllowed in server.ts (Select-String -Path packages/gm-daemon/src/server.ts -Pattern originAllowed)
server.ts:49:function originAllowed(_req: http.IncomingMessage, origin: string): boolean {
server.ts:69:  if (origin && originAllowed(req, origin)) {
server.ts:270:    if (origin && !originAllowed(req, origin)) {
server.ts:280:    if (mcpOrigin && !originAllowed(req, mcpOrigin)) {
server.ts:290:    if (origin && !originAllowed(req, origin)) {
server.ts:326:    if (origin && !originAllowed(req, origin)) {
（实现只看 origin 主机名是否 loopback，不再与 Host 比对，见 server.ts:44-65。）
```

补充我实际跑通的测试（`npx jest ... --runInBand`）：`Test Suites: 7 passed, 7 total / Tests: 54 passed, 54 total`（cage.steps、ai-edit-flow.steps、mcp.test、permissions.test、rpc-security.test、state.steps、checkpoint.test）。

## 二、逐条三态判定（对照 C1 首审）

| 首审编号 | 首审原文要点 | 三态 | 证据（file:line / 命令输出） | 判定理由 |
|---|---|---|---|---|
| 1 | `mcp.ts:27,157…` 硬编码 deploy 流 → `verify-kernel-boundary` exit 1 | 已闭合 | `mcp.ts:64-177` 已无 deploy_run/game_run/game_stop/DEPLOY_ENV_ID；命令输出 `PASS … daemon clean EXIT=0` | 脚本 exit 0；点名 6 处全部消失。A1 残余（core.ts 无条件 import legacyFlows）另列新发现。 |
| 2 | 生产 apply 绕过七道笼子（`cageApply` 无生产消费者） | 部分闭合 | `flow-ai-edit/src/index.ts:111` 调 `RPC.work.cageApply`；`work.ts:191-197` `E_CAGE_REQUIRED`；`rpc.ts:446-453`/`gm-protocol/src/rpc.ts:87-92` 已从公开 RPC 移除；测试 `ai-edit-flow.steps.ts:461-503` | 主链路确已走笼子，但 **`flow-ai-edit:88-92` 把 `status==="deleted"` 从 patch/scope 中剔除，而 `work.ts:204,237-242` 仍按 `diff.files` 执行删除** → 删除路径完全不经第②/③道（详见新发现 #N1）。且生产 spec.scope 直接取自 diff，第②道在生产路径是恒真（见 #假绿）。 |
| 3 | MCP 后门：`fs_write(project)` 直写真项目 + `work_apply` 无笼子 | 部分闭合 | `mcp.ts:56-62` `workWritableRef` 只许 `root==="work"`；`mcp.ts:64-177` 无 `work_apply`；`mcp.test.ts:145-179` 断言 `E_FORBIDDEN`/-32602 | `/mcp` 界面已收敛。但 **`/api/rpc` 仍公开 `fs.write`/`fs.copy`/`proc.*`（`gm-protocol/src/rpc.ts:63-74`），且 `/mcp` 与 `/api/rpc` 共用同一 `ensureToken()`**（`mcp.ts:215`、`rpc.ts:478`）→ 拿到 token 的 hermes 直接打 `/api/rpc` 即可 `fs.write(root:"project")`，等价后门仍在（整类未收敛）。 |
| 4 | `Origin === http://<Host>` 致 DNS rebinding 拿 token | 已闭合 | `server.ts:44-65` 只认 loopback 主机名 + `DEV_ORIGIN`，注释明确不比对 Host；`server.ts:324-342` `/api/session` 仅 POST；`rpc-security.test.ts:180-192` evil Origin→403、GET→405 | DNS rebinding 路径闭合。注意“一次性挑战（nonce）”未实现，见第五节。 |
| 5 | 子进程 `{...process.env}` 泄露云凭据给 hermes | 部分闭合 | `env.ts:11-91` 白名单+`isForbiddenEnvName`；`hermes.ts:254`、`proc.ts:92/111/201` 用 sanitize；`rpc-security.test.ts:157-178` 通过 | 修了 `proc` 与 `hermes.run`，但 **`cage.ts:296-301`（tsc）与 `cage.ts:509-519`（jest）spawnSync 未传 env → 继承全量 `process.env`**；`hermes.ts:132`、`core.ts:391`（`exec("hermes --version")`）同样继承。笼子内跑的是 agent 写的测试代码，凭据仍可被读出（详见新发现 #N2）。 |
| 6 | 白名单含 `node` 且 args 不限 → `node -e` 任意代码 | 部分闭合 | `proc.ts:46-63` 拒绝 `-e/-p/--eval/--input-type`；`rpc-security.test.ts:143-155` 覆盖 | 内联求值已封，但仍允许 `node <任意脚本>` 与 `-r/--require <任意模块>`（`assertNodeArgs` 只拦前面列出的 flag），等价 RCE 未完全收敛。 |
| 7 | 第⑦道 `spawnSync(npm,["test"],{shell:win32})` → 笼内 RCE | 已闭合 | `cage.ts:509-519` `shell:false`，固定用宿主 `jest`、不再执行项目 `scripts.test`；`rpc-security.test.ts:199-218` 源码无 `shell:true` | 通过 overlay 的 `package.json#scripts.test` 执行任意脚本这条 RCE 已断。副作用见 opposite-regression（非 jest 项目会被误拒）。 |
| 8 | overlay 跳过 node_modules，第⑦道必然找不到 jest | 部分闭合 | `cage.ts:222-241` 新增 `linkNodeModules`；`cage.steps.ts:322-380` 新增“有场景+有 test 脚本”用例 | 实现做了软链/junction。但新增用例的 `ok.test.js` 零 import，即使不软链 node_modules 也能绿（见 #假绿），未真正锁住 #8；且第⑦道实际跑的是 jest 单测数≥scenario 数，并不真执行 `.feature`。 |
| 9 | `proc.ts` `jobs` Map 只 set 不 delete、chunks 累积 | 已闭合 | `proc.ts:25-26,152-193,166-184` TTL 删除 + `MAX_JOBS=200` 淘汰 + chunk/字节上限 | 代码层面闭合；无专门内存用例（不单列阻塞）。 |
| 10 | 归档 `checkpoints-archive` 永不删除 | 已闭合 | `checkpoints.ts:6,97-106,121-122` 二级上限 `MAX_ARCHIVED_CHECKPOINTS=200`；`checkpoint.test.ts:52-68` | 实现+用例均到位。 |
| 11 | `truncateRedo` 找不到已归档快照 → 永久孤儿 | 已闭合 | `checkpoints.ts:148-160` `removeCheckpoint` 兼查 archive；`state.ts:42-62` 截断+`capTaskHistory`；`checkpoint.test.ts:70-99` | 归档孤儿路径已修并有用例。 |
| 12 | 测试自建 `undoWithEvent/redoWithEvent` 复刻生产 revoke | 已闭合 | `state.steps.ts:82-93` 改走真实 `dispatch(RPC.state.undo/redo)`；用例 `:282-311` 断言 `project.revoked`/`isRevoked()` | 删 `rpc.ts:307-340` 的 revoke 逻辑会红，消费端已锁。 |
| 13 | 套件依赖未跟踪 `dist/`，非 hermetic | 已闭合 | `package.json:19` `pretest: build:mods && build:templates && build:ui`；`module-loading.steps.ts:249-294` 改 fetch | 构建链已接入 `yarn test`。**我未实际执行 `rm -rf dist`**（禁改工作区产物），仅核实脚本链路。 |
| 14 | manifest `permissions` 只声明不执行 | 已闭合 | `mod-host.ts:4-35` `permissionedRpc` 在 `activate`/`invoke` 注入；`permissions.test.ts:35-80` | rpc 命名空间已按权限拦截。`ctx.append`/`ctx.events` 未纳入拦截，属残留（见新发现）。 |
| 15 | RPC handler 全 `params:any` + `task as TaskState` 写盘 | 部分闭合 | `rpc.ts:191-225` 新增 `requireTaskState`/`requireString`；但 `rpc.ts` 仍有 **16 个 `function …(params: any)`**（fs*、state* 除 taskPut） | 只补了 taskPut 与 projectId/prompt，其它文件/状态接口仍 any，无 schema 校验（`fs.write` 内容、`state.load` 等）。 |
| 16 | `/api/stream` 无鉴权 | 已闭合 | `server.ts:301-313` 校验 token（header 或 `?token=`）；`rpc-security.test.ts:194-197` 无 token→401；`gm-ui/src/rpc.ts:124-127` 带 token | 已闭合；token 走 query 有日志/Referer 泄露面（小）。 |
| 17 | `flow-deploy/module.json:15` 乱码「���� CloudBase」 | 被推翻 | `git show 1da9697:platform-modules/flow-deploy/module.json` 的 label 码点为 `90e8 7f72 5230 …` = “部署到 CloudBase”，本就是对的；`git diff 9ba2e64..d6fbc60` 未触碰该文件 | C1 首审这一条是终端编码导致的**误报**；修复声称“修正乱码”实际未改也没必要改。 |
| 18 | `/api/health` 0.1.0 vs `sys.health` 0.2.0 | 已闭合 | `config.ts:8` `DAEMON_VERSION="0.2.0"`；`core.ts:380` 与 `rpc.ts:356` 均引用 | 已统一。 |
| 19 | `^0.x` 只比较 major | 已闭合 | `manifest.ts:58-65` 0.x 时锁 minor（`v[0]===0 && v[1]===target[1]`） | 已闭合。 |
| 20 | sha256 可选；powershell 路径拼接可注入单引号 | 部分闭合 | `gm-agent/src/index.ts:300-310` sha256 必填（64hex 正则）；`:255-291` 用 `psQuote` 双写单引号，但仍 `powershell -Command "…"` 字符串，不是 brief 说的“参数数组” | sha256 已闭合；PowerShell 仍走 `-Command` 拼接（已转义，风险下降但未按声称改成 ArgumentList）。 |
| 21 | 场景“Chromium 打开”实为 fetch | 已闭合 | `module-loading.feature` Scenario 改为“宿主用 fetch”；`module-loading.steps.ts:249-294` 文案同步 | 命名保真已修。 |
| 22 | `__GM_MOD_HOST__` 钩子 + 测试污染 window 未还原 | 已闭合 | `App.tsx:149-151` 注释；`module-loading.steps.ts:50-59` `afterEach` 还原/删除 `globalThis.window` | 已闭合。 |

## 三、五个专项问题（必答）

### 1. 整类失效
- **S3/凭据（#5）整类未收敛**：C1 的问题是“所有 daemon 派生的子进程都继承 `process.env`”。修复只改了 `proc.exec/proc.spawn`（`proc.ts:92/111/201`）与 `hermes.run`（`hermes.ts:254`）；**同类仍在**：`cage.ts:296-301`（第⑤道 tsc）、`cage.ts:509-519`（第⑦道 jest）、`hermes.ts:132`（`hermes --version`）、`core.ts:391`（`exec("hermes --version")`）都未传过滤 env，默认继承全量。笼子内执行的是 agent 写的 test 代码，等于把 `GM_TCB_API_KEY/GM_TEO_CREDENTIALS` 直接交给不受信执行体 —— 正是 #5 要堵的场景。
- **写面（#3）整类未收敛**：只堵了 `/mcp`（`mcp.ts:56-62`），但 `/api/rpc` 仍公开 `fs.write/fs.copy/proc.*`（`gm-protocol/src/rpc.ts:63-74`），且两者共用同一 `ensureToken()`（`mcp.ts:215` vs `rpc.ts:478`）。同一 token 换条 HTTP 路由即绕回“直写真项目”。
- **删除路径（#2）整类遗漏**：见新发现 #N1，所有 `deleted` 文件都不进 patch/scope，产生同类旁路。

### 2. 假绿（修复后新增/改动用例是否“删实现仍绿”）
- `ai-edit-flow.steps.ts:461-503`“生产 apply 必须经过七道笼子”：**只锁住“走 cageApply”这一件事**（若改回 `work.apply` 会触发 `E_CAGE_REQUIRED` 变红）；但它的 patch 恒在 scope 内，**第②道在生产路径永远 ok（scope=diff 本身）**，把第②道“always return ok”仍会绿。所以该用例不能证明第②道有牙。
- `cage.steps.ts:322-380` 新增“⑧有场景且有 test 脚本”：测试文件 `ok.test.js` 无任何 import，而 jest 由 `require.resolve("jest/package.json")` 从宿主解析（`cage.ts:496`），`--rootDir overlay` 下零依赖用例即使 `linkNodeModules` 被删也能通过 → **对 #8 的软链修复是假绿**。
- `rpc-security.test.ts:157-178` env 用例只打 `proc.exec`（已修的函数），**不覆盖 cage tsc/jest**，所以 env 整类漏检仍绿。
- 判定依据：上述均为“读实现+构造不触发缺口的输入”得出；我未改代码做变异（禁改）。

### 3. opposite-regression（为收紧引入的反向问题）
- **纯删除被误拒**：`flow-ai-edit:91` 剔除 deleted → patch.files 可能为空 → `validatePatch`（`patch.ts:98-100`“patch.files 不能为空”）使第①道失败。合法“只删文件”的 AI 编辑永远 apply 不了。
- **非 jest 项目被误拒**：第⑦道（`cage.ts:471-541`）无视项目 `scripts.test`，固定跑宿主 jest 且要求 `passed >= scenario数`。用 vitest/自研 runner 的项目会被误判失败；同时 scenario 数（`.feature`）与 jest 单测数本就不是同量纲，计数比较可能误伤。
- **口径收紧但合法路径**：#4 只认 loopback + DEV_ORIGIN，若将来允许局域网访问 UI 会被 403（当前 daemon 仅监听 127.0.0.1，暂不触发）。

### 4. 回退链
- #1：删掉 MCP deploy 工具，v01 走 `handleLegacyRest`（`server.ts:349-351`）+ `legacy/flows.ts`，**v01 可回退**。
- #2：`work.apply` 从 `RPC_METHODS` 移除（`gm-protocol/src/rpc.ts:87-92`），仓内已无调用方，但**任何仓外/旧 v0.2 客户端调用会直接 `E_METHOD_NOT_FOUND`**，属单向收紧；v01 不用该 RPC，回退 v01 不受影响。
- #3：MCP 工具删除/收窄，v01 不用 MCP，**可回退 v01**。
- #4/#5：纯服务端行为，v01 同源 UI 不受影响，**可回退**。
- 结论：**回退链整体保住 v01**（legacy 模块仍 `core.ts:27` 无条件加载、v01 REST 仍可达）；代价是 v0.2 的 `work.apply`/MCP deploy 为不可逆移除。

### 5. 每族用例
| 族 | 用例文件:行 | 缺口 |
|---|---|---|
| 笼子①-⑦ | `cage.steps.ts:77`(①) `:142`(②) `:169`(③) `:196`(④) `:229`(⑤) `:256`(⑥) `:283`(⑦有场景无执行器) `:322`(⑦通过) `:382`(全过) `:425`(卡住回退) | **删除路径（deleted）无用例**；生产路径第②道恒真；第⑦道未真跑 `.feature` |
| 生产 apply | `ai-edit-flow.steps.ts:461-503` | 只覆盖新增/修改，未覆盖删除；未做“删第②道”的变异锁 |
| S1 路径越界 | `rpc-security.test.ts:119-132`、`mcp.test.ts:127-143`、`security.test.ts:127` | symlink/junction realpath 越界无专测 |
| S2 进程白名单 | `rpc-security.test.ts:134-155` | `node <任意脚本>`/`--require` 未测（#6 部分） |
| S3 凭据 | `deploy-credentials.steps.ts:196-204`、`rpc-security.test.ts:157-178` | **cage tsc/jest、hermes --version 的 env 泄露无测** |
| S4 token | `rpc-security.test.ts:98-108`（缺失/错误 401） | token 文件权限、timingSafeEqual 边界无测 |
| S5 Origin | `rpc-security.test.ts:110-117,180-192` | `/mcp` Origin 未单测（代码在 `server.ts:278-283`） |
| S6 MCP 守卫 | `mcp.test.ts:58-179` | 无；`fs_copy` 未在 MCP 暴露（n/a） |
| S7 笼子绕过 | `ai-edit-flow.steps.ts:461-503` | 删除绕过、`/api/rpc` 等价后门无测 |
| 权限体系 | `permissions.test.ts:35-80` | 缺“有权调用应放行”的正向用例；`ctx.append`/`events` 未纳管 |

## 四、新发现（首审没有的问题）

| # | 级别 | 文件:行 | 问题 | 建议 |
|---|---|---|---|---|
| N1 | 🔴 | `flow-ai-edit/src/index.ts:88-92` + `work.ts:204,237-249` | **删除路径整类绕过七道笼子**：apply 只把非 deleted 文件放进 patch/scope，但 `workApply` 按完整 `diff.files` 执行删除。agent 在 work 副本删掉 `module.json`/`kernel/...` 后，第②③道看不到该文件（patch 不含它），`workApply` 仍会把真项目里的机制文件删掉；同时纯删除会因空 patch 卡第①道。 | 把 deletion 纳入 patch/scope 并让第②③道校验删除目标；或 `workApply` 仅应用 `patch.files` 覆盖的路径，对 diff 里“不在 patch 的删除”拒绝/二次过笼。 |
| N2 | 🔴 | `cage.ts:296-301`、`cage.ts:509-519`、`hermes.ts:132`、`core.ts:391` | 子进程未传过滤 env：第⑤/⑦道（跑 agent 生成的 TS/测试）与 hermes 版本探测继承全量 `process.env`，云凭据泄露给不受信执行体。 | 这些 spawnSync/exec 统一 `env: sanitizeChildEnv()`（tcb 需部署凭据的除外，仍需最小化）。 |
| N3 | 🔴/🟡 | `gm-protocol/src/rpc.ts:63-74`、`mcp.ts:215`、`rpc.ts:478` | `/api/rpc` 与 `/mcp` 共用同一 token，`/api/rpc` 仍开放 `fs.write(root:"project")`/`fs.copy`/`proc.*`。MCP 的“project 只读”可被同 token 直接打 `/api/rpc` 绕过。 | 给 MCP 签发独立、受限的 token/能力集；或对 `/api/rpc` 的 `fs.write(root:project)` 增加“仅 UI/白名单模块”来源校验。 |
| N4 | 🟡 | `proc.ts:46-63` | `node` 仍可执行任意脚本路径及 `-r/--require <模块>`，`assertNodeArgs` 只拦 `-e/-p/--eval/--input-type`，等价任意代码未除根。 | `node` 增加脚本路径白名单；拒绝 `-r/--require/--loader/--import`。 |
| N5 | 🟡 | `rpc.ts:89-344`（16 处 `params:any`） | #15 只补了 `stateTaskPut`；`fs.write/fs.copy/state.*` 等仍无运行时 schema（如 `fs.write` 的 content 可为任意对象被 `String()` 化、`state.restore` seq 未校验）。 | 逐接口用 protocol 类型 + 手写 guard/zod。 |
| N6 | 🟡 | `cage.ts:471-541` | 第⑦道语义改变：固定宿主 jest、忽略项目 `scripts.test`，并要求 `passed >= 场景数`；非 jest 项目与“feature 数 > 单测数”的合法项目会被误拒，且并未真正执行 `.feature`。 | 明确 runner 适配或只校验“test 退出码 0”，场景执行交 BDD runner。 |
| N7 | 🟡 | `core.ts:27,248-254` | A1 残余：`legacyFlows` 仍无条件 import，`createProject/runProject/shipProject` 仍直落 legacy（不按 `arch()` 分支）。当前 v02 无入口可达，但模块恒加载。 | 按 `arch()` 延迟导入/分支，保证 v02 不链接 legacy。 |
| N8 | 🟢 | `gm-agent/src/index.ts:264-273` | #20 仍用 `powershell -Command "<拼接串>"`（`psQuote` 已转义），未按声称改参数数组（`-File`/`ArgumentList`）。 | 用 `-File` + 参数数组或 Node 内置解压。 |
| N9 | 🟢 | `server.ts:324-342` | #4“一次性挑战（nonce）”未实现，仅“POST+Origin 主机名”双条件；`/api/session` 对无 Origin 的本地 POST 仍直接发 token。 | 若威胁模型含本地进程，补短时 nonce/同源 Cookie。 |

## 五、与修复声称不符

1. **#17 “修正乱码”**：`flow-deploy/module.json` 在 `1da9697` 的 label 码点即为 `部署到 CloudBase`（正确），修复 commit 根本没改该文件；C1 首审该条是**编码显示误报**。声称“修复”与事实不符（属被推翻）。
2. **#4 “/api/session 加一次性挑战”**：实际只做了 “必须 POST + Origin 主机名白名单”（`server.ts:324-342`），没有 nonce/一次性挑战。DNS rebinding 已挡住，但“挑战”未落地。
3. **#5 “子进程 env 白名单（所有）”**：只覆盖 `proc` 与 `hermes.run`；`cage` 第⑤/⑦道、`hermes --version`、`core.probeHermes` 仍裸继承，**并非“每个 daemon 派生子进程”**（与 `env.ts:1-9` 注释相反）。
4. **#2 “删掉第②道 → 应用测试变红”**：生产 apply 用例的 patch 恒在 scope 内，单独把第②道改成恒 `ok` 不会红；只有把第②道从数组里整体删掉（长度≠7）才因 `work.ts:193` 的长度守卫变红。变异证据并不直接来自“生产 apply”用例。
5. **#3 “MCP 后门收敛”**：只收敛了 `/mcp` 工具集，未收敛同 token 的 `/api/rpc` 写面（N3）。
6. **#8 “overlay node_modules 处理”**：实现加了软链，但新增用例零依赖，无法证明软链被需要（假绿）。

## 六、总体判定

- **阻塞项数：3**（#2 删除路径整类绕过笼子 / #3 同 token 的 `/api/rpc` 写面后门 / #5 子进程 env 整类未收敛）。另有 **#8 测试假绿**（质量阻塞）、#6/#15/#20 部分闭合，需补但不单列为阻塞。
- **是否可进 M 阶段：否。** 进 M 前至少需：①删除路径纳入笼子或 `workApply` 只允许 patch 覆盖的写入；②MCP 用受限 token/能力，或对 `/api/rpc` 的 project 写面加来源校验；③`cage`/`hermes`/`core` 所有 spawn 统一 `sanitizeChildEnv`；④为 #8 补一个“测试文件 require 外部模块”的真组合用例，并补删除路径回归用例。
