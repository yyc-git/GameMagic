# 复审报告 2（针对 N1-N9 修复）

> 仓：`D:/Github/GameMagic` · 被审 commit `49d54af`（base `2fd2c3e` = 上一轮复审报告提交）
> 对照源：上一轮复审报告 `笔记/项目文档/changes/2026-12-08-v02-arch/rereview-report.md`（140 行）+ 本轮 brief `.opencode-brief-v02-fix2.md` + 修复自述 `fix2-report.md`。
> 纪律：**只审不改**。本报告未修改任何源码/测试，未做任何 git 写操作；`git status --short` 为空（仍是 `49d54af`）。本机无 `grep/rg`，下列“命令字面结果”用等价的 PowerShell `Select-String`，`node` 命令原样执行；另在系统临时目录写了 1 个一次性验证脚本（不在仓内）。

## 一、复审结论

**总判定：仍有 1 条硬阻塞（N3），不可进 M 阶段。** 上一轮复审报告的三条阻塞中，**N1 已真闭合**（删除成为一等 patch 条目 + `workApply` 白名单式写入，正/反向用例都有牙）；**N2 仅部分闭合**（点名的 4 处 + taskkill 确实全部 `assertSpawnEnv(sanitizeChildEnv())`，但 `tcb.ts` 仍 `env: process.env` 全量继承、v01 legacy 仍有裸 spawn、且没有 CI/lint 门禁兜底，仍是“逐点修”）；**N3 未闭合**：双 token 在 `/api/rpc` 上确实按 principal 裁剪了 `fs.*(project)` 与 `proc.*`，但 **`/api/session` 无需任何 token 即可 POST 换到 UI 全量 token**，MCP token 持有者可一步提权回 UI；同时 `state.*`（restore/undo/redo/taskPut/snapshot/events.append）对 MCP token 完全放行，能绕过笼子改真项目。我用一次性脚本实测：MCP token POST `/api/session` 拿到 `token === ensureToken()`，再用它 `fs.write(root:"project")` 成功落盘。

N4–N9：N5/N7/N8/N9 基本闭合；**N4 名义闭合但整类未收敛**（`NODE_OPTIONS` 环境覆盖可绕开 `-r/--require` 拦截，`node --run` 未拦）；**N6 部分闭合**（不再误拒，但 `.feature` 未执行时 gate7 仍标 `ok` 而非 `skipped`，非 jest runner 一律 skipped→ok）。6 条“与声称不符”中：#17 已被明确写“被推翻”、#4→N9、#2 变异已改为生产用例、#8 已补真 `require` 组合用例（真闭）；#5→N2 残留、#3→N3 未闭。

### 复核命令字面结果（本文硬证据）

```text
$ node --import tsx scripts/verify-kernel-boundary.ts
PASS boundary: kernel 405 lines, no business words, no primitive misuse, no module imports, daemon clean, no obfuscation
EXIT=0

$ node --import tsx scripts/verify-skeleton.ts
PASS skeleton: 34 entries and 5 packages present
EXIT=0
$ node --import tsx scripts/verify-flow.ts
PASS flow: create -> run -> deploy(dry) -> undo
EXIT=0

# spawn/spawnSync/execFile 站点（等价于 grep -rn ... | grep -v sanitizeChildEnv；因 sanitize 在下一行，行首仍会列出）
cage.ts:305: const result = spawnSync(process.execPath, [tsc, "--noEmit", "-p", config], {
cage.ts:547: const result = spawnSync(
core.ts:90:  spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
core.ts:412: exec(
hermes.ts:132: const result = spawnSync(command.cmd, command.args, {
hermes.ts:229: spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
hermes.ts:253: const child = spawn(command.cmd, command.args, {
proc.ts:156: const result = spawnSync(cmd, args, {
proc.ts:244: const child = spawn(cmd, args, { cwd, env, shell: false, windowsHide: true });
proc.ts:303: spawnSync("taskkill", ["/PID", String(job.pid), "/T", "/F"], {
tcb.ts:137: return spawnSync(process.execPath, [entry, ...args], {
（实际 env 过滤点）cage.ts:308 / cage.ts:553 / hermes.ts:134 / hermes.ts:231 / hermes.ts:259 / core.ts:92 / core.ts:415 / proc.ts:305 均 assertSpawnEnv(sanitizeChildEnv())
（唯一裸继承）tcb.ts:142: env: process.env
（v01 legacy 裸继承）legacy/flows.ts:151: env: { ...process.env, PORT: ... }；legacy/flows.ts:213 spawnSync 未传 env（默认继承）

# params: any 计数（等价 grep ... | wc -l）
18
# 其中 16 个是 rpc handler 函数，另 2 个是 enforceMcpCapability / dispatch

# process.env in env.ts / core.ts
env.ts:89: for (const [key, value] of Object.entries(process.env)) {
core.ts:404: tcb: { available: Boolean(process.env.GM_TCB_ENTRY), loggedIn: false }

# work.ts 白名单相关
work.ts:206: if (params.paths) {
work.ts:216: const declared = new Set(params.paths.map((rel) => rel.replace(/\\/g, "/").replace(/^\.\//, "")));
work.ts:217: const undeclared = diff.files.filter((file) => !declared.has(file.path));
work.ts:218: if (undeclared.length) {
work.ts:224: targets = diff.files.filter((file) => declared.has(file.path));

# MCP token（rpc.ts / mcp.ts）
rpc.ts:445: function enforceMcpCapability(method: string, params: any): void {
rpc.ts:446-457: 仅拦 proc.exec/spawn、fs.copy 的 project 端点、fs.write/mkdir/rm 的 ref.root==="project"
rpc.ts:564: const principal = identifyToken(readTokenHeader(req));
mcp.ts:226: const expected = ensureMcpToken();

# 我实际跑通的受影响套件（npx jest ... --runInBand）
PASS test/delete-path.test.ts + spawn-env + create-errors + agent        → 4 suites / 12 tests
PASS test/rpc-security.test.ts + test/mcp.test.ts                       → 2 suites / 26 tests
PASS test/ai-edit-flow.steps.ts + test/cage.steps.ts                    → 2 suites / 24 tests
合计 8 suites / 62 tests 全绿。

# 一次性提权脚本（仓外临时目录）实测输出
session status: 200
session token equals UI token: true
session token equals MCP token: false
fs.write(project) ok: true
file exists: true
MCP state.restore response: {"v":1,"id":"y","ok":false,"error":{"code":"E_INTERNAL","message":"checkpoint not found: 1"}}
# 注意最后一条是 E_INTERNAL（走到 restore 了），不是 E_FORBIDDEN —— 证明 state.restore 未被 MCP 能力集拦截。
```

## 二、逐条三态判定（对照上一轮复审报告）

| 编号 | 上轮结论 | 三态 | 证据 file:line/命令 | 理由 |
|---|---|---|---|---|
| **N1** | 删除路径整类绕过笼子 | **已闭合** | `gm-protocol/src/patch.ts:8-19`（`PatchFile.delete?`）、`:138-147`（delete 条目校验）；`cage.ts:109`（touched 取 patch.files）、`:153-158`（删 manifest 拒绝）、`:257-265`/`:705-712`（overlay/work 执行删除）；`flow-ai-edit/src/index.ts:91-121`（deleted 生成 `{path,delete:true}`、scope 含删除）；`work.ts:206-225`（undeclared→`E_CAGE_REQUIRED`，targets 限 declared）；`cage.ts:751-760`（把 patch.files 当写白名单）；用例 `delete-path.test.ts:23-61`（反向有牙）、`ai-edit-flow.steps.ts:507-533`（正向删除走完七道）。 | 删除已成为 patch 一等条目，第②/③道能看到；`workApply` 只写声明路径。反向用例表明把白名单逻辑删掉就会真删 README，正向用例表明合法删除可落盘。无残留同类旁路。 |
| **N2** | cage 第⑤/⑦道 + hermes --version + core.probeHermes 裸继承 | **部分闭合** | 已修：`cage.ts:308/553`、`hermes.ts:134/231/259`、`core.ts:92/415`、`proc.ts:305` 均 `assertSpawnEnv(sanitizeChildEnv())`；`env.ts:68-75` 新增 fail-closed 断言。残留：`tcb.ts:142 env: process.env`（`auth.tcb.status/ensure` 可达，且凭据本就走 CLI args `tcb.ts:261`，无需全量 env）；`legacy/flows.ts:151`、`:213`（v01）；无 CI/lint 门禁（`.github` 不存在，`scripts` 无该 grep）。 | 点名的 4 处已全部修好，4 条 `spawn-env` 断言真实（删实现即红）。但“凡 spawn 一律 sanitize”并未整类收敛：tcb 仍把完整 `process.env`（含 `GM_TEO_CREDENTIALS` 等无关凭据）交给子进程；`assertSpawnEnv` 只在调用处生效，新增裸 spawn 不会被任何门禁抓住。 |
| **N3** | `/api/rpc` 与 `/mcp` 共 token → RPC 侧后门 | **未闭合** | 已做：`token.ts:24-32/58-70` 双 token；`rpc.ts:432-458/460-470` 按 principal 裁剪；`mcp.ts:218-230` `/mcp` 只认 MCP token。未闭：`server.ts:324-347` `/api/session` **无 token 校验**，任何本地 POST（无 Origin 即可）拿回 `ensureToken()`；`rpc.ts:432-437` 的 `MCP_PROJECT_WRITE_METHODS` 只含 fs.*，`state.*` 不拦（实测 `state.restore` 返回 E_INTERNAL 而非 E_FORBIDDEN）。 | 上一轮的问题是“拿 MCP token 换条路由即可写真项目”。现在换成了“拿 MCP token 调 `/api/session` 换 UI token 再写真项目”，**同类后门仍在**；且 MCP token 可 `state.restore/undo/redo` 直接改真项目文件。四条形如“MCP token 直调 fs.write(project) 被拒”的用例只覆盖了“不换路由”的情形。 |
| **N4** | `node` 仍可 `-r/--require` | **部分闭合** | `proc.ts:61-99` 已拒 `-r/-r./--require/--loader/--experimental-loader/--import`（`:74-82`），脚本限 `.js/.mjs/.cjs` 且在 cwd/repo/受信工具内（`:88-98`）；用例 `rpc-security.test.ts:235-254`。残留：`env.ts:98-105` 的 overrides 只挡“名字像凭据”，`NODE_OPTIONS` 可原样进入子进程（实测 `sanitizeChildEnv({NODE_OPTIONS:"--require ./evil.cjs"})` 输出 `NODE_OPTIONS=--require ./evil.cjs`），`proc.ts:126-135/154` 会把它交给 `node` → 绕过 args 拦截；另 `node --run <script>`（本机 Node v24）无位置脚本、未被拦。 | 点名的四个 flag 已封，测试真实。但“node 不能任意代码”的整类目标没收敛：环境变量 preload 与 `--run` 是等价通道。 |
| **N5** | 16 处 `params:any` 只补 1 处 | **已闭合** | 8 个写副作用面均有 guard：`fs.write`（`rpc.ts:140-150`，`requireStringAllowEmpty`）、`fs.mkdir`（`:152-155`）、`fs.rm`（`:158-161`）、`fs.copy`（`:164-172`）、`state.snapshot`（`:291-298`）、`state.restore`（`:300-303`）、`state.task.put`（`:319-322`）、`state.events.append`（`:474-478`）；guard 定义 `:200-269`；用例 `rpc-security.test.ts:256-285`。 | 确认“8 个”= write/mkdir/rm/copy/snapshot/restore/taskPut/events.append。剩下 handler 是只读（stat/list/read/checkpoints/taskGet/eventsList）或只吃被全局校验的 `projectId`（advance/undo/redo），无额外入参需要 schema。**注意**：`params:any` 计数没降（仍 18，含 2 个 dispatch 层），只是内部加 guard，类型层未收。 |
| **N6** | 第⑦道会误拒合法项目 | **部分闭合** | `cage.ts:572-574` 改为只看退出码 + `failed===0`，不再 `passed>=场景数`；`cage.ts:507-515` 无 test 脚本→`ok:true,skipped:true`；`:520-528` 非 jest runner→`skipped:true`；用例 `cage.steps.ts:283-323/325-389`。残留：`:572-583` features 存在、jest 跑过但 `.feature` 未直接执行时仍 `ok:true`（detail 里注“未由 jest 直接执行”，但未置 `skipped`），与 brief“没跑就写 skipped 不许标 ok”字面不符；非 jest runner（如 vitest）**即使有 test 脚本**也一律 skipped→ok，测试永远不跑却算过。 | 误拒已修（这是上一轮核心）。但 skipped 语义仍有“unsupported/未执行也算 ok”的口子，只是不再误伤。 |
| **N7** | `legacyFlows` 无条件 import | **已闭合** | `core.ts:29-38` 删顶层 import、改惰性 `require("../legacy/flows")`；`:255-282` 先判 `arch()!=="v01"`；`legacy/flows.ts` 文件存在；`create-errors.test.ts:44-50` 断言 v02 拒绝、`flowRoute` 为 null；同文件 v01 用例实跑 legacy create 成功（12 tests 全绿）。 | 默认 v02 不链接 legacy，v01 仍可达（见专项 4）。 |
| **N8** | powershell 用 `-Command` 拼接 | **已闭合** | `gm-agent/src/index.ts:270-298` 写临时 `.ps1` + `["-NoProfile","-NonInteractive","-File",script,archive,destination]`，删除 `psQuote`；用例 `agent.test.ts:94-102`（源码无 `-Command`、含 `-File`）。 | 拼接串已彻底移除，路径作为真实 argv 传递。 |
| **N9** | 一次性挑战未实现 | **已闭合（声明）** | `server.ts:330-348` 明确写威胁模型：排除“已在本机同用户运行的进程”，只防恶意网页/DNS rebinding，故不实现 nonce；`fix2-report.md:93` 同步声明。 | 按要求是“声明威胁模型”而非敷衍；理由自洽。**但它与 N3 相互矛盾**：若本地进程可信，MCP token 限制本就没有对象；若本地进程不可信，`/api/session` 就是提权洞。此矛盾见新发现 #1。 |
| 不符#1 | #17“乱码”是编码误报 | **被推翻** | `fix2-report.md:99` 明写“首审 #17 被推翻……没有也不需要改该文件”；`flow-deploy/module.json` 未被本轮改动。 | 与事实一致，未再假装修过。 |
| 不符#2 | #4“一次性挑战”没做 | **已闭合** | 同 N9，`server.ts:333-338`。 | 按声明处理。 |
| 不符#3 | #5“所有 spawn”只 2 处 | **部分闭合** | 同 N2：4 处已修，但 `tcb.ts:142` / `legacy/flows.ts` 仍裸继承、无门禁。 | “所有”仍不成立；env.ts:4-8 注释“Every daemon-spawned process”是过度声明。 |
| 不符#4 | #2 变异证据不来自生产 apply | **已闭合** | 新用例 `ai-edit-flow.steps.ts:538-575`“生产 apply 越界被第 2 道拦下”；代码路径 `flow-ai-edit:91-104` 把 `paths` 当 scope、patch.files 仍含全部 diff，`cage.ts:107-130` 判 scope 外。若把 `checkScope` 改恒 ok，则 `evil.txt` 会被 writePatchToWork+workApply 落盘，用例断言 `ok===false`/`evil.txt` 不存在即红。 | 变异确实由生产 apply 用例自己变红（非长度守卫）。因禁改未实跑变异，但路径已逐行核对。 |
| 不符#5 | #3 只收敛 `/mcp` | **未闭合** | 同 N3。 | `/api/session` 提权 + `state.*` 未拦，等价后门仍在。 |
| 不符#6 | #8 新用例零依赖（假绿） | **已闭合** | `cage.steps.ts:362-372` 的 `ok.test.js` 改为 `require('jest-cucumber/package.json')`；本机 `require.resolve('jest-cucumber/package.json')` 成功，`node_modules/jest-cucumber` 存在；`linkNodeModules`（`cage.ts:227-246`）删掉后 overlay 无 node_modules，该 require 必抛、jest 非 0、`cage.ts:574` 判失败→用例红。 | 真组合依赖，确实锁住软链需求。 |

## 三、七个专项（逐条答）

### 1. 整类失效（N1/N2/N3 是整类收敛还是只修点名处）
- **N1：整类收敛。** 关键不在于“多改了一处”，而在于“删除”从“由 diff 推断”变成“patch 显式声明”，并让 `workApply` 以 patch 路径为唯一写白名单（`work.ts:216-224`）。任何“只在 work 副本里偷偷删、patch 不声明”的同类手法都会在 workApply 被拒；机制文件删除还会被第③道（`cage.ts:133-143`）拦。整类成立。
- **N2：仍是逐点修，未整类。** 上一轮栽过两次的正是“只修点名点”。本轮 4 处点名点 + taskkill 全部改好（`cage.ts:308/553`、`hermes.ts:134/231/259`、`core.ts:92/415`、`proc.ts:305`），但 `tcb.ts:142` 仍是 `env: process.env`，v01 `legacy/flows.ts:151/213` 仍裸继承；brief 建议的 `grep ... | grep -v sanitizeChildEnv` 门禁**没有落地**（仓内无 `.github`、无该 verify 脚本）。`assertSpawnEnv` 只是“调用处 fail-closed”，不是“未调用就报错”，无法防未来新增裸 spawn。
- **N3：未整类。** 只裁了 `fs.*(project)` + `proc.*`，`state.*` 与 `/api/session` 是同类“换条路”的写面/危险面（见专项 6）。这正是上一轮 N3 描述的模式（同 token 换 HTTP 路由即可绕回），只是从 `/api/rpc` 换成 `/api/session`。
- **N4（附带）：未整类。** `NODE_OPTIONS` 覆盖与 `node --run` 都是“node 任意代码”的等价通道，只封了四个 flag。

### 2. 假绿（本轮新增/改动用例删掉实现还会绿吗）
逐条给依据（均为“读实现 + 构造不触发缺口的输入”，禁改未做真变异）：
- `delete-path.test.ts:23-61`：**不假绿**。把 `work.ts:216-224` 白名单删掉，真 README 会被删且不抛错，断言 `E_CAGE_REQUIRED`/`README 仍在` 变红。
- `ai-edit-flow.steps.ts:507-533`（正向删除）：**不假绿**。删除支持回退（patch 无 delete、空 patch）会在第①道 `patch.ts:110-111` 失败。
- `ai-edit-flow.steps.ts:538-575`（#2 变异）：**不假绿**。`checkScope` 恒 ok 时 `evil.txt` 落盘，断言必红（见上）。
- `spawn-env.test.ts:107-192`：**对 4 个点位不假绿**（env undefined 或含 SECRET 即红）；**但对“整类”是假绿**：`tcb.ts` 根本没断言，新增裸 spawn 也不会红。
- `rpc-security.test.ts:182-233`（N3 四例）：**对“直调不换路由”不假绿**（删 `enforceMcpCapability` 会红）；**对 N3 目标假绿**：没有一例走 `/api/session` 提权，也没有一例测 `state.restore/undo/redo`，所以“边界可被绕过”时测试仍全绿。
- `rpc-security.test.ts:235-254`（N4）：对四个 flag 不假绿；对 `NODE_OPTIONS`/`--run` 假绿（无覆盖）。
- `rpc-security.test.ts:256-285`（N5）：对已覆盖的 3 个 guard 不假绿；其余 5 个写面 guard 无直接用例（读实现确认存在）。
- `cage.steps.ts:283-323`（N6 skipped）：**不假绿**（断 `skipped===true` 且 detail 含“没有 test 脚本”，把该分支改成 `ok:false` 或不置 skipped 会红）；但没覆盖“非 jest 有 test 脚本”和“.feature 未跑仍 ok”。
- `cage.steps.ts:325-389`（#8）：**不假绿**（真 `require('jest-cucumber/package.json')`，删软链必红）。
- `create-errors.test.ts:44-50`（N7）：**不假绿**（v02 若仍 eager 加载 legacy，`createProject` 会成功而非抛“不加载 legacy”）。
- `agent.test.ts:94-102`（N8）：是**源码字符串断言**，锁的是“字面没有 `-Command`、有 `-File`”，不是行为用例；回退到 `-Command` 会红，但属弱锁。

### 3. opposite-regression（收紧后合法路径是否被误拒）
- **N1 白名单式写入**：没有误拒。新增文件在 diff 里是 `added`，`workApply` 对 `added` 直接 `copyFileSync`（`work.ts:232-235,254-258`）；删除走 `deleted`（`:250-252`）；重命名=旧 `deleted`+新 `added`，两者都在 patch，白名单同时放行。`cageAndApply` 总是把 `patch.files` 全量作为 `paths`（`cage.ts:755-760`），生产 `apply` 也会把全部 diff 写进 patch.files（`flow-ai-edit:94-104`），因此不会出现“声明了却被当未声明”。唯一小瑕疵是 Windows 大小写/正斜杠归一（`work.ts:216` 只归一 `\` 与 `./`），极少数大小写不一致会被误判，但属边缘。
- **N3 限制对正常 AI 流程**：不误伤。`/mcp` 工具集没有 `work_apply`，AI 正常改代码走的是 UI 侧模块：`gm-ui/src/mod-host.ts:19-35` 的 `permissionedRpc` 用 UI token 调 `/api/rpc`，`flow-ai-edit` 的 `apply` 走 `work.cageApply`（`flow-ai-edit:116`）。hermes 本身也不拿 MCP token（`hermes.ts:253-260` 只传过滤 env）。所以正常流程不被 MCP 限制影响——**但也说明 MCP token 当前并未真正交给 agent**，N3 的“约束 agent”在实现上尚未接线。
- **N6**：非 jest 项目不再被误拒（`cage.ts:520-528`），这是正向修复；代价是它们永远不跑测试也算过（见专项 2/新发现）。`runCage` 仍固定 `runtime.path:"index.html"`（生产 `flow-ai-edit:114`），无 index.html 的项目第⑥道仍会失败——这是旧问题，非本轮引入。
- **N4**：脚本必须在 cwd/repo/受信工具内（`proc.ts:91-98`），仓外合法脚本会被拒；对 UI 调用者可用 `cwd` ref 指到 work/project 规避，属可接受收紧。

### 4. 回退链（`GM_ARCH=v01` 是否仍可用）
- **可用。** `core.ts:35-38` 的 `require("../legacy/flows")` 指向 `packages/gm-daemon/legacy/flows.ts`（实际存在）；`create-errors.test.ts` 在 `GM_ARCH=v01` 下实跑 `createProject`（走 legacy create）通过，在 v02 下抛“不加载 legacy”——动态 import 后 v01 路径确实可达。`server.ts:356-358` 在 v01 下仍把 `/api/*` 交给 `handleLegacyRest`。
- 代价：v01 的 `legacy/flows.ts:149-155`（run）与 `:213-219`（ship）仍 `{...process.env}`/默认继承，凭据会传给生成的 `dist/server.js` 与 tcb；v01 是过渡路径，但这与 N2“整类”相悖。
- 单向收紧仍在：v02 的 `work.apply` 已不在 `RPC_METHODS`（`gm-protocol/src/rpc.ts:87-92`），旧客户端会 `E_METHOD_NOT_FOUND`；`work_apply` MCP tool 也已移除。v01 不依赖它们，回退不受影响。

### 5. 每族用例（族 → 用例 file:line → 缺口）
| 族 | 用例 file:line | 缺口 |
|---|---|---|
| 笼子①–⑦ | `cage.steps.ts:77`① / `:142`② / `:169`③ / `:196`④ / `:229`⑤ / `:256`⑥ / `:283`⑦skipped / `:325`⑦通过 / `:391`全过apply / `:434`卡住回退 | 删除机制文件（module.json/kernel）只有第③道逻辑、无专门用例；第⑦道 `ok` 时 `.feature` 未真执行 |
| 生产 apply | `ai-edit-flow.steps.ts:461`正常 / `:507`删除 / `:538`越界 | 无“重命名”专例；无二进制变更专例（见新发现 #5）；无 `/api/session` 提权用例 |
| 安全项（路径/ Origin / token / stream） | `rpc-security.test.ts:100-134,287-325` | `/api/session` 只测了“GET 405”“evil Origin 403”，没测“无 token POST 发 UI token” |
| 双 token 能力面 | `rpc-security.test.ts:182-233` + `mcp.test.ts:58-185` | 缺 `state.*`/`hermes.run`/`auth.tcb.ensure`；缺“UI token 打 /mcp 应 401”；缺 `/api/session` 提权 |
| env 白名单 | `spawn-env.test.ts:107-192`（4 条） | 缺 `tcb.ts`、缺 v01 legacy、缺“新增裸 spawn”的 CI/lint 门禁 |
| N4 | `rpc-security.test.ts:235-254` | 缺 `NODE_OPTIONS`、`node --run` |
| N5 | `rpc-security.test.ts:256-285` | 8 个写面只测 3 个 |
| N7 | `create-errors.test.ts:44-50` | 无（v01 可达性由同文件 v01 用例隐式覆盖） |
| N8 | `agent.test.ts:94-102` | 静态断言，非行为用例 |
| #8 组合 | `cage.steps.ts:325-389` | 无（真 require） |

### 6. 双 token 完整性（服务端强制还是“客户端不给”）
**结论：`/api/rpc` 上的 fs/proc 是服务端强制；但整体边界不是服务端强制的——`/api/session` 是未鉴权的 UI-token 铸币口，等于“客户端只要愿意就能拿全量能力”。** 实测：MCP token POST `/api/session`（无 Origin）返回 `token===ensureToken()`（见第一节脚本输出），随后 `fs.write(root:"project")` 成功。MCP token 在 `/api/rpc` 的逐方法能力见第五节。

### 7. 白名单式写入的完备性
- **删除算“声明”。** `PatchFile.delete`（`patch.ts:13-18`）→ `validatePatch` 允许 content 缺省（`:141-146`）→ `checkScope` 的 `touched` 取 `patch.files`（`cage.ts:109`）→ `writePatchToWork` 删 work（`:705-707`）→ `workApply` 按 `deleted` 删真项目（`work.ts:250-252`）。删除目标若不在 patch，`work.ts:217-223` 直接拒绝。
- **重命名不漏。** 生产 `apply` 对 `deleted` 发 `{path,delete:true}`、对其它从 work 读内容发 `{path,content}`（`flow-ai-edit:95-104`）；旧名和新名都会进 patch.files。若只声明其中一个，另一个在 diff 里就是 undeclared → `E_CAGE_REQUIRED`。因此“删旧+写新”两者必须都声明，不会漏。
- **边界情形**：空 patch 被 `patch.ts:110-111` 拒；重复 path 被 `:133-136` 拒；`paths` 与 diff 的归一/大小写不一致会误判（见专项 3）。`workApply` 只在 `params.paths` 存在时启用白名单（`work.ts:206`），但 `work.apply` 不在公开 RPC（`gm-protocol/src/rpc.ts:87-92`、`rpc.ts:532-533` 无 case），唯一生产调用 `cageAndApply` 必传 `paths`（`cage.ts:755-760`），故生产路径完备。

## 四、新发现

| # | 级别 | 文件:行 | 问题 | 建议 |
|---|---|---|---|---|
| 1 | 🔴 | `server.ts:324-347`、`token.ts:24-32`、`rpc.ts:563-568` | **`/api/session` 无鉴权发 UI 全量 token**：任何能 POST 到 loopback 的进程（含拿到 MCP token 的 MCP 客户端）都能换到 UI token，双 token 边界形同虚设。实测 `session token equals UI token: true`，随后 `fs.write(root:"project") ok:true`。 | `/api/session` 改为需一次性 nonce/同源 Cookie，或不向非 UI 客户端发 token；至少 MCP token 不得换 UI token。若坚持 N9 的“本地进程可信”模型，则应在文档承认“MCP token 不是安全边界”，否则与 N3 自相矛盾。 |
| 2 | 🔴 | `rpc.ts:432-437,445-458` | **MCP 能力集漏掉 `state.*` 写面**：MCP token 可 `state.restore`/`state.undo`/`state.redo` 还原真项目文件，`state.task.put`/`state.snapshot`/`state.events.append` 改项目元数据，均不经笼子。实测 `state.restore` 走到 E_INTERNAL（未被 `E_FORBIDDEN` 拦）。 | 在 `enforceMcpCapability` 里对 MCP 显式拒绝 `state.restore/undo/redo/taskPut/snapshot/eventsAppend`（或限定只读子集），并补作用例。 |
| 3 | 🟡 | `tcb.ts:137-143`；`legacy/flows.ts:149-155,213-219` | **N2 整类残留**：`runTcb` 用 `env: process.env`（凭据其实经 CLI args 传，见 `tcb.ts:261`，无需全量 env）；v01 legacy run/ship 也全量继承。`auth.tcb.status/ensure` 默认对 MCP 放行，MCP 可触发这两个 spawn。 | 统一 `env: assertSpawnEnv(sanitizeChildEnv())`；legacy 至少 `sanitizeChildEnv()`。补 `tcb`/v01 的 SECRET_SENTINEL 断言。 |
| 4 | 🟡 | `env.ts:98-105`、`proc.ts:126-135,154`、`proc.ts:61-99` | **N4 可绕过**：`NODE_OPTIONS` 不在禁止名正则内，作为 env override 原样进子进程（已实测 `NODE_OPTIONS=--require ./evil.cjs`），`node` 会据此预加载任意模块；`node --run <script>`（Node v24）也无位置脚本、不被拦。 | 拒绝 `NODE_OPTIONS`/`NODE_PATH` 等危险 env；拒绝 `--run`（及 `node -` 读 stdin）；`env.ts` overrides 改为白名单而非黑名单。 |
| 5 | 🟡 | `flow-ai-edit/src/index.ts:100-103`、`rpc.ts:119-138` | **生产 apply 把二进制当 UTF-8**：`apply` 对所有非删除文件走 `fs.read`（默认 utf8），二进制（图片/字体）会被替换字符污染后再写回真项目。笼子不校验编码，`workApply` 直接拷 work 内容。 | `apply` 遇到 `DiffFile.binary===true` 时走 base64/二进制读写，或直接拒绝二进制变更；补一条二进制用例。 |
| 6 | 🟢 | `cage.ts:572-583`、`:520-528` | **N6 语义残留**：features 存在、jest 跑过但 `.feature` 未直接执行时仍 `ok:true`（未置 `skipped`）；非 jest runner 即使有 test 脚本也 skipped→ok，导致 vitest/mocha 项目的测试永远不跑却算过。 | `.feature` 未执行就按 brief 置 `skipped:true`（或真跑 BDD）；非 jest runner 若要 skip，应在 detail/事件里显式标注“未验证”，并在 UI 明示。 |
| 7 | 🟢 | `rpc.ts:89-394` | **N5 类型层未收**：`params:any` 仍 18 处（16 handler + 2 dispatch），只靠运行时 guard；`fs.read` 的 `encoding` 未校验合法 `BufferEncoding`，非法值会 500。 | 用 `gm-protocol` 的 `*Params` 类型 + 手写 guard；补 encoding 校验。 |

## 五、双 token 能力清单（逐方法：允许/拒绝）

> 前提：以下为 `/api/rpc` 上“持 MCP token”时的能力（`rpc.ts:445-470` 的 `enforceMcpCapability`）；UI token 为全量。`/mcp` 只暴露 `fs_read/fs_list/fs_write/fs_mkdir/fs_rm/work_create/work_diff/work_cageApply/state_undo/state_redo`（`mcp.ts:69-186`），且全部以 principal="mcp" 分发。

| RPC 方法 | MCP token 经 `/api/rpc` | 说明 |
|---|---|---|
| `fs.stat` / `fs.list` / `fs.read` | **允许** | 读任意 root（含 project） |
| `fs.write` / `fs.mkdir` / `fs.rm` | **仅 work 允许；`ref.root:"project"` 拒绝** | `rpc.ts:455-457`；template/projects 在 `resolveRef` 本来就只读（`paths.ts:105-123`） |
| `fs.copy` | **from/to 任一 root:"project" 拒绝；其余允许** | `rpc.ts:449-453`；实际只剩 work↔work |
| `proc.exec` / `proc.spawn` | **拒绝** | `rpc.ts:446-448` |
| `proc.poll` / `proc.kill` / `proc.logs` | **允许** | 未拦：可查/杀任意 job（DoS 面） |
| `state.snapshot` | **允许（写项目 .gamemagic）** | 未拦 |
| `state.restore` | **允许（改真项目文件）** | 未拦；实测非 E_FORBIDDEN |
| `state.checkpoints` / `state.task.get` / `state.events.list` | **允许（读）** | — |
| `state.task.put` | **允许（写 task.json）** | 未拦 |
| `state.advance` / `state.undo` / `state.redo` | **允许（写状态，undo/redo 会还原真项目文件）** | 未拦 |
| `state.events.append` | **允许（写事件）** | 未拦 |
| `work.create` | **允许（project→work 复制）** | — |
| `work.diff` / `work.list` | **允许（读）** | — |
| `work.discard` | **允许（删 work run）** | 只动 work |
| `work.cageApply` | **允许（过七道后写真项目）** | 设计上的唯一真项目写入口，但它是 MCP 可触发的 |
| `work.apply` | **拒绝（不在 RPC_METHODS）** | `gm-protocol/src/rpc.ts:87-92` |
| `hermes.status` | **允许** | — |
| `hermes.run` | **允许（spawn hermes 跑 work 副本）** | 未拦；间接 spawn |
| `hermes.sessions` / `hermes.messages` | **允许（读 state.db）** | — |
| `auth.tcb.status` / `auth.tcb.ensure` | **允许（spawn tcb，且 tcb 用全量 env）** | 未拦；见新发现 #3 |
| `sys.health` / `sys.describe` | **允许** | `sys.health` 不 spawn |
| `sys.agent.provision` | **允许（会 spawn hermes --version 探测）** | 间接 spawn，已 sanitize |
| **`POST /api/session`** | **无 token 即可换 UI token** | `server.ts:324-347`；**这是最大漏网** |

**漏网/危险面汇总**：`/api/session` 提权（🔴）、`state.*` 真项目写（🔴）、`hermes.run`/`auth.tcb.ensure` 间接 spawn（🟡）、`proc.poll/kill/logs` 跨 job（🟢）。`work.apply` 确实已消失，无漏网。

## 六、总体判定

- **阻塞项数：1**（N3：双 token 可经未鉴权的 `/api/session` 提权回 UI token，且 `state.*` 写面未纳入 MCP 能力集，等价后门仍在）。
  另有 **N2（tcb/v01 裸 env + 无门禁）、N4（NODE_OPTIONS/--run）、N6（.feature 未跑仍 ok）** 三条部分闭合需补，但不单列为进 M 的硬阻塞；N1 已真闭合，N5/N7/N8/N9 已闭合。
- **是否可进 M 阶段：否。** 进 M 前至少需：①堵住 `/api/session` 无鉴权发 UI token（或明确放弃“MCP token 是安全边界”并同步删掉误导性声明）；②把 `state.restore/undo/redo/taskPut/snapshot/events.append` 纳入 MCP 拒绝清单；③`tcb.ts` 与 v01 legacy 统一 sanitize，并加 `grep ... | grep -v sanitizeChildEnv` 门禁；④`NODE_OPTIONS`/`--run` 收口；⑤补真项目写面/MCP 能力的对应用例（尤其 `/api/session`、`state.*`）。
