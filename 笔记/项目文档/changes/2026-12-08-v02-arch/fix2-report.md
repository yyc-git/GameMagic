# 第 2 轮修复报告（复审 N1–N9 + 与声称不符 6 条）

> 仓：`D:/Github/GameMagic`
> 代码基线：`d6fbc60`（第 1 轮修复），复审报告 commit `2fd2c3e` 仅新增报告、未改源码。
> 纪律：本轮未执行任何 git 写操作（无 commit / push / add / checkout / reset）。
> 结论：**N1 / N2 / N3 三条阻塞已闭合；N4–N9 与 6 条“与声称不符”逐条处理。**
> `yarn test` = **27 suites / 194 tests 全绿**；`yarn typecheck` 0 错；4 个 verify 脚本 exit 0；源码 0 个 `.js`。

---

## 一、阻塞项（N1 / N2 / N3）

### N1 删除路径整类绕过七道笼子 —— 已闭合（推荐方案 A）

改动：

| 文件 | 行 | 内容 |
|---|---|---|
| `packages/gm-protocol/src/patch.ts` | 12-23 | `PatchFile` 增加 `delete?: boolean`，`content` 改为可选；删除成为一等 patch 条目 |
| `packages/gm-protocol/src/patch.ts` | 138-147 | `validatePatch` 支持删除条目（`delete:true` 时 content 可缺省；非删除仍必须是 string） |
| `platform-modules/flow-ai-edit/src/index.ts` | 85-117 | 生产 apply 对 `status==="deleted"` 生成 `{path, delete:true}`；`scope = paths ?? 全部 diff`，删除也进 scope/mustTouch |
| `packages/gm-daemon/src/cage.ts` | 107-130 | `checkScope` 的 `touched` 来自 `patch.files`，删除条目被计入第②道 |
| `packages/gm-daemon/src/cage.ts` | 153-158 / 257-265 / 705-712 | `checkDependencies` 拒绝删 manifest；`buildOverlay` / `writePatchToWork` 对删除条目执行 `rmSync` |
| `packages/gm-daemon/src/work.ts` | 204-225 | `workApply` 白名单式写入：`params.paths` 之外的 diff 条目一律 `E_CAGE_REQUIRED`，不再“按完整 diff 写盘” |
| `packages/gm-daemon/src/cage.ts` | 750-762 | `cageAndApply` 把 `patch.files` 路径作为写白名单传给 `workApply` |

验收（两条用例都贴运行结果）：

1. 反向：patch 只声明 `index.html`，work 副本里偷偷删掉 `README.md` → 被拦。
   测试：`test/delete-path.test.ts` → `N1 delete path cannot bypass the cage › patch declaring only index.html cannot smuggle a README.md deletion`
   断言：抛 `E_CAGE_REQUIRED` 且信息含 `README.md`，真项目 `README.md` 仍在。
   结果：`PASS packages/gm-daemon/test/delete-path.test.ts`（1 passed）。

2. 正向：合法删除走完七道后落盘。
   测试：`test/ai-edit-flow.steps.ts` → `删除路径正常走完七道`
   结果：`✓ 删除路径正常走完七道 (47340 ms)`，第 1–7 道全 `ok`，真项目 `README.md` 被删除。

### N2 子进程 env 未收敛（整类）—— 已闭合

改动：

| 文件 | 行 | 内容 |
|---|---|---|
| `packages/gm-daemon/src/env.ts` | 62-78 | 新增 `assertSpawnEnv(env)`：子进程 env 出现凭据命名即抛错（fail-closed） |
| `packages/gm-daemon/src/env.ts` | 106 | `sanitizeChildEnv()` 返回前统一过 `assertSpawnEnv` |
| `packages/gm-daemon/src/cage.ts` | 305-310 | 第⑤道 tsc `spawnSync` 传 `env: assertSpawnEnv(sanitizeChildEnv())` |
| `packages/gm-daemon/src/cage.ts` | 550-556 | 第⑦道 jest `spawnSync` 同上 |
| `packages/gm-daemon/src/hermes.ts` | 131-137 | `hermes --version` `spawnSync` 同上 |
| `packages/gm-daemon/src/core.ts` | 410-416 | `probeHermes` 的 `exec` 同上 |
| `core.ts:88-94` / `hermes.ts:228-233` / `proc.ts:288-292` | taskkill 三处也统一传过滤 env |
| `packages/gm-agent/src/index.ts` | 148-166 | `readAgentVersion` 探测也剥离凭据命名变量 |

验收（4 条独立断言，非一条）：`test/spawn-env.test.ts`
- `cage gate #5 (tsc) does not inherit credentials`
- `cage gate #7 (jest) does not inherit credentials`
- `hermes --version probe does not inherit credentials`
- `core.probeHermes exec does not inherit credentials`

每条断言在 `GM_TCB_API_KEY=SECRET_SENTINEL` 下触发对应 spawn，断言捕获的 `options.env` 已定义且不含 `SECRET_SENTINEL` / `GM_TCB_API_KEY`。结果：`PASS test/spawn-env.test.ts`（4 passed）。

### N3 `/api/rpc` 与 `/mcp` 共用 token —— 已闭合（方案 A：双 token + 服务端能力集）

改动：

| 文件 | 行 | 内容 |
|---|---|---|
| `packages/gm-daemon/src/config.ts` | 55-62 | 新增 `mcpTokenFile()`（`runtime/token.mcp`） |
| `packages/gm-daemon/src/token.ts` | 7-33 | `ensureToken()` = UI 全量 token；`ensureMcpToken()` = agent 受限 token |
| `packages/gm-daemon/src/token.ts` | 54-70 | `identifyToken()` 把请求 token 映射为 `ui` / `mcp` / `null` |
| `packages/gm-daemon/src/rpc.ts` | 445-460 | `enforceMcpCapability`：MCP token 禁 `proc.exec/spawn`；禁 `fs.write/mkdir/rm` 对 `root:"project"`；禁 `fs.copy` 的 project 端点 |
| `packages/gm-daemon/src/rpc.ts` | 461-467 / 560-570 | `dispatch(method, params, principal)`；`handleRpc` 按 token 判定 principal |
| `packages/gm-daemon/src/mcp.ts` | 5-11 / 226-230 | `/mcp` 只认 MCP token；所有工具以 `principal="mcp"` 分发 |
| `packages/gm-daemon/src/index.ts` | 16 / 21 | 启动时同时签发两枚 token |

验收（三条请求 + 一条正向）：`test/rpc-security.test.ts`
- `N3: MCP token cannot write the real project via /api/rpc` → `E_FORBIDDEN`
- `N3: UI token may write the real project` → `ok:true`
- `N3: MCP token cannot run proc.exec` → `E_FORBIDDEN`
- `N3: MCP token may still write the work root` → `ok:true`（合法子集保留）
结果：`PASS test/rpc-security.test.ts`（24 passed）。

---

## 二、N4–N9

| # | 改动位置 | 修法 / 验收 |
|---|---|---|
| **N4** | `proc.ts:61-99` | `assertNodeArgs` 拒绝 `-r`/`--require`/`--loader`/`--experimental-loader`/`--import`；node 脚本必须 `.js/.mjs/.cjs` 且位于 cwd / repo / 已解析受信 tool（tcb、hermes）；`assertArgs` 改为在 cwd 之后校验。验收：`N4: node preload flags are rejected`、`N4: node only runs .js/.mjs/.cjs scripts`（E_SPAWN_DENIED） |
| **N5** | `rpc.ts:189-236` 等 | 新增 `requireRef`/`requireObject`/`requireStringAllowEmpty`/`requireFiniteNumber`；`fs.write` content 必须 string、`fs.copy` from/to 必须对象、`fs.stat/list/read/mkdir/rm` ref 校验、`state.snapshot/restore`、`state.events.append.payload` 校验；proc `jobId` 校验。覆盖有写副作用接口 ≥8 个。验收：`N5: fs.write requires a string content`、`N5: fs.copy requires object from/to`、`N5: state.restore requires a numeric seq`（均 E_BAD_REQUEST） |
| **N6** | `cage.ts:471-566`；`test/cage.feature`、`test/cage.steps.ts` | 第⑦道改为“判退出码 0 且 failed=0”，**不再要求 `passed >= 场景数`**；仅支持 jest，项目无 test 脚本 → `ok:true, skipped:true`（真实“没有测试”），非 jest runner → `ok:true, skipped:true` 并注明未执行；detail 明确 `.feature` 未由 jest 直接执行。用例 ⑦ 改为断言 skipped，不再误拒 |
| **N7** | `core.ts:28-41,253-281` | 删除顶层 `import * as legacyFlows`；`legacyFlows()` 惰性 `require`，`invokeLegacyModule`/`flowRoute` 先判 `arch()!=="v01"` 直接拒绝/返回 null，v02 不加载 legacy。验收：`N7: v0.2 architecture never links the legacy flows`（`createProject` reject、`flowRoute` 为 null） |
| **N8** | `gm-agent/src/index.ts:270-296` | zip 解压改为写临时 `.ps1` + `powershell -File <script> <archive> <dest>` 参数数组，彻底移除 `-Command` 拼接；同时删除 `psQuote`。验收：静态用例 `N8: zip extraction uses -File with an argument array, never -Command` |
| **N9** | `server.ts:324-345` | 明确写入威胁模型：V0.2 不实现一次性 nonce；威胁模型为“恶意网页 / DNS rebinding”，不含已在本机以同用户运行的进程（其可直接读取 0600 token 文件），故 nonce 无实际收益。保留 POST + loopback Origin 双条件 |

---

## 三、与“声称不符”的 6 条

1. **#17“乱码”**：**首审 #17 被推翻**——`flow-deploy/module.json` 的 label 本就是“部署到 CloudBase”，首审是终端编码误报，本轮没有也不需要改该文件。
2. **#4“一次性挑战”**：按 N9 处理，明确威胁模型并说明不实现 nonce 的理由（代码 `server.ts:333` + 本报告）。
3. **#5“所有 spawn”**：按 N2 处理，补到 4 处点名 spawn + taskkill + agent 探测；并新增 `assertSpawnEnv` 作为 fail-closed 判据。
4. **#2 变异证据不来自生产 apply**：本轮**重做变异**。临时把 `checkScope` 改成恒 `ok:true` 后，生产 apply 用例自己变红：
   - 测试名：`生产 apply 越界被第 2 道拦下`
   - 失败信息：`Failing step: "结果应被第 2 道拦下"` / `expect(received).toBe(expected)` / `Expected: false` / `Received: true`
   - 还原后：`✓ 生产 apply 越界被第 2 道拦下`。
5. **#3 只收敛 `/mcp`**：按 N3 处理，双 token + 服务端能力集，`/api/rpc` 用 MCP token 写 project / 跑 proc 均被拒。
6. **#8 假绿（零依赖）**：`test/cage.steps.ts` 的 `ok.test.js` 改为 `require('jest-cucumber/package.json')` 真组合用例。临时删掉 `linkNodeModules` 后：
   - 测试名：`⑧有场景且有 test 脚本时第 7 道通过`
   - 失败信息：`Failing step: "第 7 道应为通过"` / `Expected: true` / `Received: false`
   - 还原后：`✓ ⑧有场景且有 test 脚本时第 7 道通过`。

---

## 四、本轮验收输出（命令字面结果）

```text
$ yarn typecheck
Done in 2.99s.                         # 0 errors

$ npx jest --config packages/gm-daemon/jest.config.ts --runInBand test/delete-path.test.ts test/spawn-env.test.ts --verbose
PASS packages/gm-daemon/test/spawn-env.test.ts
  ✓ cage gate #5 (tsc) does not inherit credentials
  ✓ cage gate #7 (jest) does not inherit credentials
  ✓ hermes --version probe does not inherit credentials
  ✓ core.probeHermes exec does not inherit credentials
PASS packages/gm-daemon/test/delete-path.test.ts
  ✓ patch declaring only index.html cannot smuggle a README.md deletion
Test Suites: 2 passed, 2 total
Tests:       5 passed, 5 total

$ npx jest --config packages/gm-daemon/jest.config.ts --runInBand test/ai-edit-flow.steps.ts --verbose
  ✓ 生产 apply 必须经过七道笼子
  ✓ 删除路径正常走完七道
  ✓ 生产 apply 越界被第 2 道拦下
Test Suites: 1 passed, 1 total
Tests:       14 passed, 14 total

$ npx jest --config packages/gm-daemon/jest.config.ts --runInBand test/rpc-security.test.ts --verbose
  ✓ N3: MCP token cannot write the real project via /api/rpc
  ✓ N3: UI token may write the real project
  ✓ N3: MCP token cannot run proc.exec
  ✓ N3: MCP token may still write the work root
  ✓ N4: node preload flags are rejected
  ✓ N4: node only runs .js/.mjs/.cjs scripts
  ✓ N5: fs.write requires a string content
  ✓ N5: fs.copy requires object from/to
  ✓ N5: state.restore requires a numeric seq
Tests:       24 passed, 24 total

$ yarn test
Test Suites: 27 passed, 27 total
Tests:       194 passed, 194 total
Snapshots:   8 passed, 8 total

$ yarn verify:skeleton   → PASS skeleton ... EXIT=0
$ yarn verify:flow       → PASS flow: create -> run -> deploy(dry) -> undo EXIT=0
$ yarn verify:boundary   → PASS boundary: kernel 405 lines ... EXIT=0
$ yarn verify:e2e        → PASS e2e ... EXIT=0

$ 源码 .js 文件（packages/*/src、platform-modules/*/src、game-modules/*/src、scripts）
(no output)  → 0 个
```

### 变异记录（临时改动，已还原）

```text
# 变异 2：checkScope 恒 ok
× 生产 apply 越界被第 2 道拦下
  Failing step: "结果应被第 2 道拦下"
  Expected: false / Received: true
# 还原后：✓ 生产 apply 越界被第 2 道拦下

# 变异 8：linkNodeModules 直接 return
× ⑧有场景且有 test 脚本时第 7 道通过
  Failing step: "第 7 道应为通过"
  Expected: true / Received: false
# 还原后：✓ ⑧有场景且有 test 脚本时第 7 道通过
```

### `git status --short`（原样）

```text
 M packages/gm-agent/src/index.ts
 M packages/gm-daemon/jest.config.ts
 M packages/gm-daemon/src/cage.ts
 M packages/gm-daemon/src/config.ts
 M packages/gm-daemon/src/core.ts
 M packages/gm-daemon/src/env.ts
 M packages/gm-daemon/src/hermes.ts
 M packages/gm-daemon/src/index.ts
 M packages/gm-daemon/src/mcp.ts
 M packages/gm-daemon/src/proc.ts
 M packages/gm-daemon/src/rpc.ts
 M packages/gm-daemon/src/server.ts
 M packages/gm-daemon/src/token.ts
 M packages/gm-daemon/src/work.ts
 M packages/gm-daemon/test/agent.test.ts
 M packages/gm-daemon/test/ai-edit-flow.steps.ts
 M packages/gm-daemon/test/cage.feature
 M packages/gm-daemon/test/cage.steps.ts
 M packages/gm-daemon/test/create-errors.test.ts
 M packages/gm-daemon/test/helpers.ts
 M packages/gm-daemon/test/mcp.test.ts
 M packages/gm-daemon/test/rpc-security.test.ts
 M packages/gm-protocol/src/patch.ts
 M platform-modules/flow-ai-edit/src/index.ts
 M "笔记/项目文档/changes/2026-12-08-v02-arch/specs/ai-edit-flow.feature"
?? packages/gm-daemon/test/delete-path.test.ts
?? packages/gm-daemon/test/spawn-env.test.ts
?? "笔记/项目文档/changes/2026-12-08-v02-arch/fix2-report.md"
```

## 五、约束遵守

- 未做任何 git 写操作。
- 未放宽判据：N6 的 `skipped` 只用于“项目确实没有 test 脚本 / runner 不受支持”，不是“跑不过就跳过”；与 `ok:false` 的失败严格区分。
- 未删除用例；`cage.feature` ⑦ 的语义随 N6 修正而更新，⑧ 升级为真组合用例。
- 每个修点均先全文 `grep`（`spawnSync|spawn|execFile|exec`、`process.env`、`params:any`）后整类处理。
