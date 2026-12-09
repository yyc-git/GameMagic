# 第 3 轮修复报告（N3 硬阻塞 + N2/N4/N6 残留）

> 仓：`D:/Github/GameMagic` · 上一轮复审基于 `49d54af`，本报告提交时工作区基线已由外部推进到 `46a1209`（含复审报告 2 与 OpenGame 笔记）。
> 纪律：本轮每条均先全量枚举同类站点，再一次性收敛，并补门禁/用例防复发。**未做任何 git 写操作、未放宽判据、未删用例。**

## 一、结论

| 编号 | 上轮状态 | 本轮状态 | 收敛方式 |
|---|---|---|---|
| **N3a** `/api/session` 提权 | 未闭合 | **已闭合** | 删除 HTTP 换 token 路径；token 只注入同源 HTML |
| **N3b** `state.*` 等 MCP 写面 | 未闭合 | **已闭合** | MCP 改为 **fail-closed allow-list**，未分类方法一律拒绝 |
| **N2** tcb/v01 legacy 裸 env | 部分闭合 | **已闭合** | 全量枚举 spawn 站点后逐点收敛 + `spawn-env-check` 门禁 |
| **N4** `NODE_OPTIONS` / `--run` | 部分闭合 | **已闭合** | 危险 env 统一剔除 + `--run` 参数拒绝 + 用例 |
| **N6** `.feature` 未跑仍 ok | 部分闭合 | **已闭合** | `ok`/`skipped` 分离 + 事件/UI 显示 + 正反用例 |

**整类 vs 逐点：本轮 5 条全部是“整类收敛 + 门禁/用例防复发”，无逐点交付。**

## 二、N3a：`/api/session` 不再发 UI token

- 删除 `/api/session` 的 token 交换分支，任何方法访问都显式 404（`server.ts:348`）。
- daemon 返回 `index.html` 时注入 `window.__GM_TOKEN__` / `__GM_PROTOCOL_VERSION__` / `__GM_DEV_ORIGIN__`（`server.ts:114-126`、`server.ts:153`）。
- UI 从注入的 bootstrap 读取 token，不再 POST `/api/session`（`packages/gm-ui/src/rpc.ts:30-42`）。
- 本地开发者保留 `--print-token`（`packages/gm-daemon/src/index.ts`）与 token 文件。

实测（仓外一次性脚本）：

```text
[N3a] MCP POST /api/session -> status 404, body {"error":"会话令牌不再通过 HTTP 交换"}
[N3a] GET / -> status 200, injected token equals UI token: true, RPC sys.health ok: true
```

对应回归用例：`rpc-security.test.ts` 的 N3a 三条（MCP 换 token 404、任意方法均非 token 端点、HTML 注入 token 后可调 RPC）。

## 三、N3b：MCP 能力面逐方法清单（实测）

MCP 侧不再维护“只拦几个 fs.*”的拒绝清单，而是 `MCP_ALLOWED_METHODS` 白名单（`rpc.ts:444`），未在清单内的方法一律 `E_FORBIDDEN`（`rpc.ts:470-482`）；写方法还必须是 `work` 根（`rpc.ts:433`、`:480`）。因此新增 RPC 方法默认对 MCP 关闭，避免再次“漏一个写面”。

| RPC 方法 | MCP token | 实测 |
|---|---|---|
| `state.restore` | 拒绝 | `E_FORBIDDEN` |
| `state.undo` | 拒绝 | `E_FORBIDDEN` |
| `state.redo` | 拒绝 | `E_FORBIDDEN` |
| `state.task.put` | 拒绝 | `E_FORBIDDEN` |
| `state.snapshot` | 拒绝 | `E_FORBIDDEN` |
| `state.events.append` | 拒绝 | `E_FORBIDDEN` |
| `state.advance` | 拒绝 | `E_FORBIDDEN` |
| `fs.write|mkdir|rm (root:"project")` | 拒绝 | `E_FORBIDDEN` |
| `fs.copy (from/to root:"project")` | 拒绝 | `E_FORBIDDEN` |
| `proc.exec|spawn|poll|kill|logs` | 拒绝 | `E_FORBIDDEN` |
| `work.discard` | 拒绝 | `E_FORBIDDEN` |
| `hermes.run` | 拒绝 | `E_FORBIDDEN` |
| `auth.tcb.status|ensure` | 拒绝 | `E_FORBIDDEN` |
| `sys.agent.provision` | 拒绝 | `E_FORBIDDEN` |
| `fs.stat|list|read` | 允许 | `ok` |
| `fs.write|mkdir|rm (root:"work")` | 允许 | `ok` |
| `fs.copy (work↔work，非 project)` | 允许 | `ok` |
| `work.create|diff|list` | 允许 | `ok` |
| `work.cageApply` | 允许（唯一真项目写入口，过七道） | `ok` |
| `state.checkpoints|task.get|events.list` | 允许（只读） | `ok` |
| `hermes.status|sessions|messages` | 允许（只读） | `ok` |
| `sys.health|describe` | 允许 | `ok` |

实测输出（摘要，完整矩阵见 `rpc-security.test.ts` 的 N3b 用例，共 21 个拒绝 + 18 个允许断言）：

```text
[N3b deny] state.restore -> E_FORBIDDEN
[N3b deny] state.undo -> E_FORBIDDEN
[N3b deny] state.redo -> E_FORBIDDEN
[N3b deny] state.task.put -> E_FORBIDDEN
[N3b deny] state.snapshot -> E_FORBIDDEN
[N3b deny] state.events.append -> E_FORBIDDEN
[N3b deny] fs.write -> E_FORBIDDEN
[N3b deny] proc.exec -> E_FORBIDDEN
[N3b allow] fs.stat -> ok
[N3b allow] fs.list -> ok
[N3b allow] fs.read -> ok
[N3b allow] work.create -> ok
[N3b allow] work.diff -> ok
[N3b allow] work.list -> ok
[N3b allow] sys.health -> ok
```

同时删掉 `/mcp` 上已无权限的 `state_undo` / `state_redo` 工具（`mcp.ts` TOOLS），`mcp.test.ts` 改为断言其不存在。

## 四、N2：spawn env 整类收敛 + 门禁

先枚举 `packages/gm-daemon/src` 与 `legacy` 的全部 `spawn|spawnSync|execFile|exec` 站点，再收敛残留：

- `tcb.ts:145`：`env: process.env` → `assertSpawnEnv(sanitizeChildEnv())`
- `legacy/flows.ts:154`（run）：`{ ...process.env, PORT }` → `assertSpawnEnv(sanitizeChildEnv({ PORT }))`
- `legacy/flows.ts:223`（ship）：补 `env: assertSpawnEnv(sanitizeChildEnv())`
- `proc.ts` 两处 spawn 改为在 options 内直接 `assertSpawnEnv(sanitizeEnv(...))`，使门禁可在调用表达式内静态识别。

新增 `scripts/spawn-env-check.ts`：扫描 `src/` 与 `legacy/`，对每个 spawn 调用做括号平衡提取，调用体内没有 `sanitizeChildEnv|assertSpawnEnv` 即 `exit 1`；接入 `pretest`（`yarn test` 前置）并新增 `yarn verify:spawn-env`。

门禁正常：

```text
$ npx tsx scripts/spawn-env-check.ts
PASS spawn-env: every spawn site in gm-daemon src/legacy filters child env (2 dirs)
EXIT=0
```

故意把 `tcb.ts` 的 `env: assertSpawnEnv(sanitizeChildEnv())` 改回 `env: process.env` 后：

```text
FAIL spawn-env: child-process spawn without sanitizeChildEnv/assertSpawnEnv:
  packages/gm-daemon/src/tcb.ts:138  (process.execPath, [entry, ...args], { ... shell: false, // N2: credentials travel via CLI args ...
EXIT=1
```

（验证后已恢复，`git diff` 仅剩预期改动。）

## 五、N4：环境预加载通道与 `node --run`

- `env.ts:64` 新增危险环境变量集合 `NODE_OPTIONS`、`NODE_PATH`，在基础 env 与 per-call overrides 两条路径都剔除（`env.ts:105`、`:115`）。
- `proc.ts:66` 新增 `--run` 拦截（`proc.ts:83`）。

实测：

```text
[N4] child NODE_OPTIONS -> "<unset>" (ok=true)
[N4] node --run -> E_SPAWN_DENIED
```

用例：`rpc-security.test.ts` 的 “NODE_OPTIONS / NODE_PATH overrides are stripped” 与 “node --run is rejected”。

## 六、N6：gate7 的 `skipped` 语义

- 保留 `ok` 表示“是否阻塞”，新增/使用 `skipped` 表示“是否真的执行”。无 test 脚本、非 jest runner 仍为 `ok:true, skipped:true`。
- 新增 `featureLoadedByTests`（`cage.ts:488`）：扫描 overlay 内测试源码，只有测试实际 `loadFeature(...)` 引用该 `.feature` 才算执行；否则在 jest 通过时返回 `ok:true, skipped:true`（`cage.ts:618-629`），不再把“没跑”当“通过”。
- `cage.check` 事件带上 `skipped`（`cage.ts:781`）；UI 事件流显示 `[skipped]` 与 `detail`（`packages/gm-ui/src/components.tsx`）。

实测（有 `.feature`、jest 能跑但没有任何测试加载该 feature）：

```text
[N6] gate7 ok=true skipped=true detail=场景 1，jest 退出码 0，通过 1，失败 0.feature 未被任何测试加载执行（skipped，未当作通过）
```

正/反用例：
- 反：`cage.steps.ts` ⑨ + `cage.feature` 新增场景，断言 `ok:true, skipped:true`。
- 正：⑧ 的测试文件改为真正 `loadFeature('./.gamemagic/specs/inherited/sample.feature')`，断言 `ok:true, skipped` 为空且 detail 含“已由测试加载执行”。

## 七、最终验收

```text
yarn typecheck
Done in 5.23s.   # 0 errors

yarn test
PASS spawn-env: every spawn site in gm-daemon src/legacy filters child env (2 dirs)
Test Suites: 27 passed, 27 total
Tests:       203 passed, 203 total
Snapshots:   8 passed, 8 total

yarn verify:skeleton  -> PASS skeleton: 34 entries and 5 packages present (EXIT=0)
yarn verify:flow      -> PASS flow: create -> run -> deploy(dry) -> undo (EXIT=0)
yarn verify:boundary  -> PASS boundary: kernel 405 lines ... (EXIT=0)
yarn verify:e2e       -> PASS e2e: UI shell (injected token), /api/mods, module bundle, RPC sys.health (EXIT=0)
yarn verify:spawn-env -> PASS spawn-env ... (EXIT=0)
```

- 源码 `.js` 文件：`packages|platform-modules|game-modules` 的 `src/` 下计数 **0**（排除 node_modules）。
- `git status --short`：只有本轮预期的源码/测试/脚本改动；无 git 写操作。

## 八、防复发清单

| 问题类 | 防复发机制 |
|---|---|
| 新增裸 spawn | `scripts/spawn-env-check.ts`（`pretest` + `verify:spawn-env`），故意注掉一处实测 `exit 1` |
| MCP 能力面漏方法 | `MCP_ALLOWED_METHODS` fail-closed：新增 RPC 默认拒绝，必须显式分类 |
| 换路由提权 | `/api/session` 已删除并显式 404；UI token 仅同源 HTML 注入；`verify-e2e` 也从 HTML 取 token |
| node 任意代码 | args 拦截 `--run` + env 剔除 `NODE_OPTIONS/NODE_PATH`（两侧都有用例） |
| “没跑算通过” | `skipped` 与 `ok` 分离；事件/UI 显示；正反用例锁定 |
