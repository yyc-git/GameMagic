# GameMagic V0.2 架构重构方案

> 仓：`D:\Github\GameMagic`（独立开源仓，monorepo）
> 变更目录：`笔记/项目文档/changes/2026-12-08-v02-arch/`
> 性质：**纯方案轮**。本文只描述目标架构、契约、迁移与验收，不含任何业务实现代码。
> 🔴 更正（2026-12-08，用户指出）：`D4` 的原用户决策只有「hermes 最小闭环（改副本→出 patch→应用才写回）」；**副本路径 `.gamemagic/work/<run-id>/` 是 bot 细化的实现细节**，原文中把它标成「D4 已细化 / D4 字面」属越权冒充，已改。
> 继承事实：凡标「见继承上下文 #N」的，直接沿用 `.opencode-brief-v02-plan.md` ① 表中已核实到 `file:line` 的结论，**本轮不重查**。

---

## 1. 结论摘要

一句话：**把「流程逻辑」全部搬进浏览器里的前端模组，把 daemon 压缩成一组带白名单的本地原语，用一份独立协议包 `gm-protocol` 作为唯一契约，AI 编辑走「副本 → patch → 用户应用」的最小闭环。**

| 维度 | V0.1 现状 | V0.2 目标 |
|---|---|---|
| 平台运行位置 | daemon 里用 `require()` 跑 CommonJS 流程模组（`packages/gm-daemon/src/core.ts:198-216`） | daemon 不再加载流程；**浏览器宿主动态 `import()` 前端 TS bundle** 跑流程 |
| 模组形态 | `platform-modules/*/index.js`（CommonJS JS，见继承上下文 #14） | `src/index.ts` + webpack → `dist/static/js/main.js`（对齐 GTS-Play，见继承上下文 #1/#2） |
| 系统调用 | 散落在 daemon/模组里 | 统一收敛到 daemon 原语：`fs.* / proc.* / state.* / work.* / hermes.* / auth.tcb.* / sys.*`（D2） |
| 契约 | 类型散在 `gm-shared`，流程靠 `module.json.params.action` | 新增 `gm-protocol`（类型 + 常量 + stage 词表），对齐 `unit-protocol`（见继承上下文 #2/#3） |
| AI 编辑 | 无 | `hermes -z` 在 `.gamemagic/work/<run-id>/` 副本里跑，按 `sessions.cwd` 取会话，`messages` 取思考，diff 成 patch，用户点「应用」才写真项目（D3 + bot 细化的 D4 实现） |
| 思考展示 | 无 | 平台 stage 词表归一化（分析→规划→编辑→校验→完成）+ 原文可折叠（D5） |
| 撤销 | 只有 `undo`，`pop()` 不可逆（见继承上下文 #15） | `{checkpoints[], cursor}` 游标模型，`undo→redo→undo` 可往返 |
| 部署 | 依赖手工 `tcb login`，失败即报错 | 读 `~/.teo-credentials.json` 自动 `tcb login -k`（D8 需求） |
| 测试 | 7 jest + 1 feature + 0 E2E（见继承上下文 #16） | L1 单测 + L2 feature/steps + UI snapshot + 1 条 Playwright 真浏览器链路 |

**为什么这样改（对应需求原话）**

- 需求 1「只有系统调用落到本地？平台不是跑在浏览器？」→ 平台逻辑在浏览器，**副作用全部经 RPC 落到本地 daemon**；daemon 无业务、只有原语，所以"落地的只有系统调用"成立（§3 Q1/Q11）。
- 需求 2/8「都要 TS」「怎么都是 nodejs，平台在浏览器」→ 模组源码全 TS，产物由 webpack 打成浏览器 bundle（D1/D6），Node 仅保留 daemon 原语 + 模板服务端。
- 需求 3「要用用户本地 hermes」+ 需求 4「思考展示、平台角度归一化」→ Q4/Q5。
- 需求 5「没有重做吗」→ Q7。
- 需求 6「部署失败」→ Q8。
- 需求 7「UI 也要 BDD/快照」+ 需求 9「feat 流程」→ Q10 与全部 `.feature`。

**三大风险（先看）**

1. **hermes 无法被文件沙箱约束**：`-z` 模式 approvals 自动绕过、`--safe-mode` 不限制写盘（见继承上下文 #7/#8），副本机制只保护"真项目不被直接改"，挡不住 hermes 写副本之外的绝对路径 → §9 明确声明 + Q11。
2. **`tcb login -k` 会把密钥放进命令行**（见继承上下文 #12），存在进程表/日志泄露面 → Q8 给出脱敏与缓存策略，并列入待拍板。
3. **一次性切换**：REST → RPC、CJS → ESM bundle、模板 `.cjs` → `.ts` 是破坏性改动，必须分步 + 每步可回退（§5、Q12）。

---

## 2. 目标架构

### 2.1 分层图

```
┌─────────────────────────────────────────────── 浏览器（唯一平台运行时）──────────────────────────────────────────────┐
│                                                                                                                        │
│  gm-ui（React/Vite 外壳）                    gm-mod-host（模组宿主）                                                     │
│   ├ 项目列表 / 运行预览 iframe               ├ GET /api/mods 拉 manifest                                                │
│   ├ AI 编辑面板（stage + 原文折叠）           ├ 校验 protocolRange / permissions                                          │
│   ├ 撤销 / 重做按钮                           ├ 动态 import("/mods/<id>/main.js")（ESM bundle）                          │
│   └ 错误横幅 / hint                          └ 构造 ModContext { project, rpc, events, ui, log }                         │
│                          │                                   │                                                          │
│                          └───────────────┬───────────────────┘                                                          │
│                                          ▼                                                                              │
│              platform-modules/*（TS 源码 → webpack ESM bundle，浏览器执行）                                              │
│              ├ flow-new-game   ─ 建目录/拷模板/替换需求/快照/写 meta（调 fs.* / state.*）                                 │
│              ├ flow-run-game   ─ proc.spawn node server.js + 就绪探测（调 proc.*）                                       │
│              ├ flow-deploy     ─ auth.tcb.ensure + proc.exec tcb hosting deploy（调 auth.* / proc.*）                     │
│              └ flow-ai-edit    ─ work.create → proc.exec hermes -z → hermes.run → work.diff/apply/discard                  │
│                                          │                                                                              │
│                        RPC：HTTP POST /api/rpc  +  SSE GET /api/stream                                                   │
│                                          ▼                                                                              │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
                                            │
┌────────────────────────────────────────── 本地 daemon（Node，只做原语）───────────────────────────────────────────────┐
│  rpc-router（方法白名单 + Origin/Token 校验 + 权限网关 + 请求体上限）                                                    │
│   ├ fs.*        ── 项目根/模板根/工作根内的读写（PathRef + path.relative 校验）                                          │
│   ├ proc.*      ── spawn/exec/poll/kill/logs，cmd ∈ {node, tcb, hermes}，数组参数、禁 shell                              │
│   ├ state.*     ── 委托 gm-kernel：events / checkpoints / task cursor(undo/redo)                                        │
│   ├ work.*      ── 副本沙箱：create / diff / apply / discard（AI patch）                                                │
│   ├ hermes.*    ── 读 ~/.hermes/state.db（sessions/messages），定位会话、取 reasoning                                     │
│   ├ auth.tcb.*  ── 读 ~/.teo-credentials.json + tcb login -k + 登录态缓存                                               │
│   └ sys.*       ── health / describe(方法集) / 版本                                                                     │
│                                                                                                                        │
│  gm-kernel（纯 TS 库，无业务词）：appendEvent / readEvents / snapshot / restore / task-cursor                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
                                            │
                                            ▼
   本地文件系统：projects/、templates/game-scaffold/、<project>/.gamemagic/、~/.hermes/state.db、~/.teo-credentials.json
```

### 2.2 每层职责

| 层 | 职责 | 明确不做 |
|---|---|---|
| `gm-ui` 外壳 | 项目列表、运行预览、AI 面板、撤销/重做、错误提示 | 不碰 FS、不直接跑进程 |
| `gm-mod-host` | 拉 manifest、协议校验、`import()` bundle、能力网关、构造 `ModContext`、SSE 分发 | 不含任何流程知识 |
| `platform-modules/*` | 具体流程编排（建/跑/部署/AI 改），只通过 `ctx.rpc` 调原语 | 不直接 `require fs/child_process`（浏览器也没有） |
| `gm-protocol` | 唯一契约：类型、常量、错误码、事件、manifest、stage 词表、纯函数 `normalizeTrace` | 无 Node/浏览器副作用 |
| daemon `rpc-router` | 方法白名单、鉴权、限流、参数校验、错误映射 | 不含 `new-game / deploy / flow` 等业务词 |
| daemon 原语 | 唯一的系统调用出口（FS/进程/DB/凭据） | 不做业务编排、不读 stdout 猜结果 |
| `gm-kernel` | 事件流、checkpoint、任务游标（undo/redo） | 不含业务词、不 import 模组 |

### 2.3 关键数据流

**A. 新建项目（浏览器编排，daemon 落盘）**

```
flow-new-game.create(input)
  → rpc.fs.mkdir({root:'project', path:'.'})
  → rpc.fs.copy({from:{root:'template'}, to:{root:'project'}})
  → rpc.state.snapshot({projectId,label:'scaffold'})
  → rpc.fs.write/替换模板占位符 {{REQUIREMENT}}（HTML/MD 转义）
  → rpc.fs.mkdir(.gamemagic/{events,checkpoints,notes}) + write config.json
  → rpc.state.task.put(...)  → rpc.state.events.append(project.created)
  → SSE 广播 → UI 刷列表
```

**B. AI 编辑（副本 → patch → 应用）**

```
flow-ai-edit.run(projectId, prompt)
  → work.create   : 复制真项目（排除 .gamemagic/node_modules/dist）→ <project>/.gamemagic/work/<runId>/
  → proc.exec     : node(hermes 入口) -z <prompt> --in <workDir> --safe-mode   （数组参数、无 shell、超时）
  → hermes.run    : 按 cwd=<workDir> 定位 sessions 行 → 读 messages（reasoning/tool_calls/content）
  → normalizeTrace: 在 gm-protocol 里把 messages 归一化成 stage 段 + 原文块
  → work.diff     : 副本 vs 真项目 → 文件级 diff（unified 仅展示）
  → UI            : 显示 分析→规划→编辑→校验→完成（原文可折叠）+ patch 列表
  → work.apply    : 先 snapshot('pre-ai-apply')，再按文件整替写回；失败 state.restore 回滚
  → flow-run-game : 运行，看到效果
  → work.discard  : 清理副本
```

**C. 撤销/重做**

```
undo: cursor>0 ? restore(checkpoints[cursor-1].seq); cursor--; index=checkpoints[cursor].step
redo: cursor<checkpoints.length-1 ? cursor++; restore(checkpoints[cursor].seq); index=checkpoints[cursor].step
new op after undo: checkpoints = checkpoints.slice(0, cursor+1); push(new); cursor=last  （截断 redo 栈）
```

---

## 3. Q1–Q12 逐条作答

> 每条固定五段：**结论 / 实现形态 / 契约 / 判据 / 风险**。

### Q1 浏览器 / daemon 的 RPC 契约

**结论**
- 传输：**请求-响应用 `POST /api/rpc`（JSON）**，**服务端推送用 `GET /api/stream`（SSE）**；不引入 WebSocket。复用 V0.1 已验证的 SSE 广播形态（`packages/gm-daemon/src/server.ts:170-173`、`core.ts:175-178`）。
- 方法集：7 个命名空间、全部是原语（见 §4.1）。
- 鉴权：**绑定 `127.0.0.1` + `Origin` 白名单（同源或 `DEV_ORIGIN`，见 `packages/gm-daemon/src/config.ts:4-5`）+ 非 GET 强制 `Content-Type: application/json`**；再加**每进程一次性 RPC Token**（daemon 启动生成，注入同源页面，`X-GM-Token` 校验）作为纵深防御。Token 不写盘、不出现在 URL。

**实现形态**
- 单入口 `handleRpc`：解析 `{v,id,method,params,modId}` → 方法白名单查表 → 权限网关（`modId` 声明的 permissions）→ 参数 zod 校验 → 调原语 → 统一成功/错误包。
- SSE 单通道按 `kind` 分流：`event`（项目事件，沿用 `{projectId,event}`）、`proc`（进程输出块）、`ai`（stage/进度）；断线由客户端降级到 `proc.poll` / `state.events.list` 轮询。
- CORS 仅对白名单 Origin 回 `Access-Control-Allow-Origin`，预检只放行 `POST,GET,OPTIONS` 与 `Content-Type,X-GM-Token`。

**契约（摘要，完整见 §4.1）**

```
POST /api/rpc
  req : { v:1, id:string, modId:string, method:string, params:object }
  ok  : { v:1, id, ok:true, result:any }
  err : { v:1, id, ok:false, error:{ code:ErrorCode, message:string, details?:any } }
GET /api/stream (SSE)
  data: { kind:'event', projectId, event } | { kind:'proc', jobId, seq, stream, text, ts } | { kind:'ai', runId, stage, ... }
```

错误码：`E_BAD_REQUEST(400)`、`E_UNAUTHORIZED(401)`、`E_FORBIDDEN(403)`、`E_NOT_FOUND(404)`、`E_METHOD_NOT_FOUND(404)`、`E_CONFLICT(409)`、`E_PAYLOAD_TOO_LARGE(413)`、`E_TIMEOUT(408)`、`E_FS_ESCAPE(403)`、`E_SPAWN_DENIED(403)`、`E_HERMES_UNAVAILABLE(503)`、`E_AUTH_REQUIRED(401)`、`E_INTERNAL(500)`。

**判据**
- `POST /api/rpc` 带非法 Origin → 403 `E_FORBIDDEN`；带其它源 → 403；缺/错 Token → 401 `E_UNAUTHORIZED`。
- `sys.describe` 返回的方法集与 §4.1 表逐项相等（快照断言）。
- 请求体 >1 MiB → 413（沿用 `server.ts:59-63` 上限思路）。

**风险**
- 浏览器端无法真正隐藏 Token（同源脚本可读）→ 仅防外部站点/CSRF，不防本机恶意扩展；列入 §9。

---

### Q2 前端模组加载机制

**结论**
- 模组 = **ESM bundle**，构建产物固定 `dist/static/js/main.js`（对齐 GTS-Play `package.json:3`，见继承上下文 #1）。
- 宿主（`gm-mod-host`）从 `GET /api/mods` 拿 manifest，校验 `protocolRange` 与 `permissions`，再 `await import(/* @vite-ignore */ entryUrl)`，调用导出的 `activate(ctx)`。
- 模组通过 `ModContext` 拿到**项目上下文 + 类型化 RPC 客户端 + 事件订阅 + UI 挂载点**；**不直接访问 Node API**。

**manifest 字段**（完整 schema 见 §4.3）
```json
{
  "id": "flow-new-game",
  "kind": "platform-flow",
  "layer": "platform",
  "version": "0.2.0",
  "protocol": "gm-protocol",
  "protocolRange": "^0.2.0",
  "format": "esm",
  "entry": "./dist/static/js/main.js",
  "exports": ["activate", "deactivate"],
  "permissions": ["fs.*", "state.*"],
  "params": { "action": "create", "label": "新建项目" },
  "ui": { "action": true, "panel": null }
}
```

**产物路径与服务**
- 源 `platform-modules/<id>/src/index.ts` → webpack → `platform-modules/<id>/dist/static/js/main.js`（可附带 `.css`）。
- daemon 静态路由 `GET /mods/<id>/<path>` 从该模组 `dist/` 读取，走同一套 `path.relative` 越界校验（复用 `server.ts:78-98` 思路）。

**宿主加载（形态，非实现）**
```
mods = await fetch('/api/mods').then(r=>r.json())
for m of mods:
  assert semverSatisfies(HOST_PROTOCOL, m.protocolRange)
  assert m.permissions ⊆ HOST_GRANTABLE
  const mod = await import(new URL(m.entryUrl, location.origin))
  const ctx = makeModContext(m, { project, rpc: createRpc(m.id), events, ui, log })
  mod.activate(ctx)
```

**`ModContext` 契约**
```ts
interface ModContext {
  modId: string;
  protocolVersion: string;
  project: { id: string; name: string; requirement?: string };
  rpc: GmRpcClient;                                  // 按 permissions 裁剪
  events: { list(): Promise<GmEvent[]>; subscribe(h: (e: GmEvent) => void): () => void };
  ui: { mount(el: HTMLElement): void; toast(msg: string, level?: "info"|"warn"|"error"): void };
  log(level: "debug"|"info"|"warn"|"error", msg: string, data?: unknown): void;
}
```

**判据**
- Playwright：加载页面后 `window.__GM_MOD_HOST__.loaded` 含 4 个模组 id；Network 有对 `/mods/<id>/dist/static/js/main.js` 的 200 响应，且 `window.__GM_MOD_HOST__.activated` 含对应 id。
- 篡改 manifest `protocolRange` 为不兼容 → 宿主拒绝并列出原因，其它模组仍加载。
- 缺少 `dist/static/js/main.js` → 该模组状态 `error`，不阻塞其它模组。

**风险**
- bundle 在浏览器执行、权限网关在客户端，恶意模组可直接调任意 RPC 方法 → 服务端的**方法白名单**仍兜底，但细粒度能力隔离需 per-mod token（§8 D10）。

---

### Q3 `gm-protocol` 包内容

**结论**
- 新建 `packages/gm-protocol`，**零运行时依赖**（仅类型与冻结常量），定位等同 `unit-protocol`（见继承上下文 #2/#3）。
- 它是 **wire contract** 的唯一来源：RPC 方法名/参数/返回、错误码、事件类型、manifest schema、`PathRef`、`TaskState/Checkpoint`、AI stage 词表与纯函数 `normalizeTrace`。
- 依赖方向：`gm-protocol` 被 `gm-kernel`、`gm-daemon`、`gm-ui`、`platform-modules/*` 依赖；**它不依赖任何人**。`gm-shared` 合并进 `gm-protocol`（见 §8 D16、Q12）。

**契约（清单）**
- 常量：`GM_PROTOCOL_VERSION`、`RPC`（方法名冻结表）、`ERROR_CODES`、`STAGES`、`PATH_ROOTS`、`META_DIR`、`DEFAULT_HERMES_TIMEOUT_MS`。
- 类型：`RpcRequest/RpcResponse/RpcError`、各方法 `Params/Result`、`GmEvent/GmEventType/RunResult/ShipResult/Health`、`ProjectSummary`、`ModuleManifest/ModDescriptor`、`PathRef`、`TaskState/Checkpoint/TaskCursor`、`RawMessage/AiTrace/StageSegment`、`TcbAuthStatus/DiffFile`。
- 纯函数：`normalizeTrace(messages) -> AiTrace`、`satisfiesRange`、`isStage`（**无 fs/无 DOM**，可单测）。

**谁依赖谁**
```
gm-protocol（0 依赖）
   ├─ gm-kernel        （事件/游标类型）
   ├─ gm-daemon        （RPC 方法名、schema、错误码）
   ├─ gm-ui            （RPC 客户端类型、manifest、AiTrace）
   └─ platform-modules （ModContext、RpcClient、stage）
gm-shared → 删除或薄 re-export 一版（D16）
```

**判据**
- `yarn typecheck` 含 `gm-protocol`；`packages/gm-protocol/src` 不含 `node:` / `document`（grep 为空）。
- `normalizeTrace` 单测覆盖 5 类 messages 映射（Q5）。

**风险**
- 协议演进需版本化：`GM_PROTOCOL_VERSION` 与 manifest `protocolRange` 双重校验，避免旧 bundle 调新 daemon。

---

### Q4 hermes 接入完整链路

**结论**
- 用 `hermes -z <prompt> --in <workDir> --safe-mode` 非交互执行（见继承上下文 #6/#8），**不解析 stdout**。
- 跑完按 **`sessions.cwd = <workDir>`** 定位会话（见继承上下文 #9），再读 `messages` 取结构化思考（见继承上下文 #10）。
- 副本位于 `<project>/.gamemagic/work/<runId>/`（**bot 细化，非用户拍板**；D13 已定项目内）；复制时排除 `.gamemagic` 自身以防递归。
- 并发用 `runId` 隔离副本目录，`cwd` 天然区分会话；超时/取消用 `proc.kill` 树杀（复用 `core.ts:61-74` 的 `taskkill /T /F` 思路）。

**实现形态**
1. `work.create`：`runId = <ISO时间戳>-<短随机>`；复制真项目（排除 `node_modules/dist/.gamemagic`）到 `work/<runId>`；返回 `{runId, baseDir}`。
2. **基线快照**：调用前记录 `sessions` 的已知最大 `started_at` 与已存在 id 集合（`hermes.baseline`）。
3. `proc.exec`：`cmd='node'`, `args=[hermesEntry,'-z',prompt,'--in',workDir,'--safe-mode']`，`shell:false`，`timeoutMs=600000`（可配），`cwd=workDir`。hermes 入口定位方式与 `tcb` 一致（`GM_HERMES_ENTRY` → PATH shim 解析 → `hermes` 命令）。
4. `hermes.locate`：轮询查询
   ```sql
   SELECT id, cwd, started_at, model, title, message_count
   FROM sessions
   WHERE cwd = ? AND started_at >= ? AND id NOT IN (<baseline ids>)
   ORDER BY started_at DESC LIMIT 2
   ```
   接受 `cwd` 的原始/规范化两种形态（Windows 盘符大小写、`\`/`/`、去尾斜杠）。若匹配 0 → 退避重试 5×200ms（进程退出后 DB 落库有延迟）→ 仍 0 则 `E_HERMES_SESSION_NOT_FOUND`；若 >1（同 cwd 并发）→ 取 `started_at` 最晚且 `id` 不在基线的一条，并记录 `ambiguous:true`。
5. `hermes.messages`：按 `session_id` 升序读 `messages`，取 `role/content/reasoning/reasoning_content/reasoning_details/tool_calls/tool_name/display_kind/timestamp`。
6. 返回 `{runId, sessionId, exitCode, messages, timedOut}`；归一化在 `gm-protocol.normalizeTrace` 完成，**不在 daemon 解析 stdout**。
7. 结束：成功/失败都保留副本供审阅，`work.discard` 或 TTL 清理（默认 24h）。

**契约**
- `hermes.run { projectId, prompt, timeoutMs? } -> { runId, sessionId?, exitCode, timedOut, messages: RawMessage[], classification }`
- 失败分类枚举：`hermes_missing | timeout | nonzero_exit | no_session | empty_messages | no_changes | apply_conflict | path_escape`。
- 超时：`proc.kill` 后返回 `classification:'timeout'`，事件 `ai.run.failed { reason:'timeout' }`。

**判据**
- 真跑后 `state.db.sessions` 新增一行 `cwd = <workDir>`；`messages` 中至少一条 `reasoning`/`reasoning_content` 非空（见 §7-4）。
- 并发两次（不同 runId/不同 workDir）→ 两行 session 各自匹配，不串会话。
- 人为把 `timeoutMs` 设 1ms → 进程被杀、`classification=timeout`、无残留子进程（`tasklist` 无 PID）。

**风险**
- Windows `cwd` 规范化不一致可能导致定位失败 → 双形态匹配 + 模糊回退；列入 §9。
- `started_at` 精度/时区 → 用 `id NOT IN baseline` 作主判据、`started_at` 仅辅助。
- **hermes 可能写副本之外**（见 Q11/§9），副本机制不构成安全边界。

---

### Q5 思考归一化

**结论**
- 平台 stage 词表固定 5 个（英文 key + 中文展示），把 hermes 的 `messages` 归一化成"平台角度"的阶段序列 + 可折叠原文。
- 归一化是 `gm-protocol` 里的**纯函数** `normalizeTrace(messages)`，浏览器调用、可单测；daemon 只提供原始 messages。

**stage 词表**
| key | 中文 | 语义 |
|---|---|---|
| `analyze` | 分析 | 读取/检索/理解项目与需求 |
| `plan` | 规划 | 形成方案、拆解步骤 |
| `edit` | 编辑 | 写/改/删/移动文件 |
| `verify` | 校验 | 运行、测试、构建、检查 |
| `done` | 完成 | 汇总结果、结束 |

**messages → stage 映射规则**

| message 特征 | 映射 | 说明 |
|---|---|---|
| `role='user'` | 不作为 stage（记为 `input` 原文块） | 用户提示词 |
| `reasoning` / `reasoning_content` 非空，且当前尚未发生任何 edit 工具 | `analyze` | 前期思考 |
| 同上，但在已有 edit 之后 | `verify` | 改后复盘/自检 |
| 有 `reasoning` 且出现"计划/步骤/将要"等规划性内容（由 tool 序列推断：首个 edit 前的纯思考段） | `plan` | 与 `analyze` 用"是否已读文件"区分：纯读后 → `plan` |
| `tool_calls.name ∈ {read,list,glob,grep,search,ls,cat}` | `analyze` | 观察类工具 |
| `tool_calls.name ∈ {write,edit,apply_patch,mkdir,rm,mv,cp}` | `edit` | 变更类工具 |
| `tool_calls.name ∈ {run,exec,test,build,lint,check,tsc}` | `verify` | 校验类工具 |
| 最后一条 `role='assistant'` 且 `content` 非空、位于最后一次 edit 之后 | `done` | 收尾总结 |
| 无法识别 | `analyze`（并保留 `raw`，`confidence:'low'`） | 兜底不丢信息 |

> 规则优先级：`tool_calls` > `reasoning` > `content`；`reasoning_details`（结构化）优先于 `reasoning` 字符串。
> `plan` 的判定：若某段 reasoning 之前已有 read 工具、且其后紧跟 edit 工具、且此前无 edit → 归 `plan`；否则归 `analyze`。该判定在纯函数中实现，单测锁定。

**聚合粒度**
- **按连续同 stage 合并**为一段（`StageSegment`），不是每条 message 一段。
- 每段记录 `messageIds`、`startTs/endTs`、`title`（取该段首条 reasoning 的首句或工具名）、`summary`（截断 140 字）、`raw[]`（原文块：`{role,kind,text,toolName?,ts}`）。
- 空 reasoning 的工具 message 仍进入 `raw`，但不新增段。

**原文折叠数据形态**
```ts
interface RawChunk { role: "user"|"assistant"|"tool"|"system"; kind: "reasoning"|"content"|"tool_call"|"tool_result"; text: string; toolName?: string; ts: string }
interface StageSegment { stage: StageKey; title: string; summary: string; startTs: string; endTs: string; messageIds: string[]; raw: RawChunk[]; confidence: "high"|"low" }
interface AiTrace { runId: string; sessionId: string; stages: StageSegment[]; input: RawChunk[]; truncated: boolean }
```
UI 用 `<details>` 渲染每段"原文"（默认收起）。

**判据**
- 单测：给定 5 组样例 messages，`normalizeTrace` 输出 stage 序列为 `analyze→plan→edit→verify→done`。
- Playwright：AI 面板可见 5 个 stage 标签按序排列；点"原文"展开后能看到 `reasoning` 文本；默认收起。

**风险**
- hermes 工具名集合可能变化 → 映射表放 `gm-protocol` 常量，未知工具兜底 `analyze` 且标 `confidence:'low'`，不丢数据；列入 §9。

---

### Q6 patch 生成与应用

**结论**
- **展示用 unified diff，应用用"文件级整替"**：diff 仅用于人看，apply 以整文件覆盖/删除/新增为单位，避免 unified 补丁在 Windows 换行/上下文漂移下打不上的问题。
- 所有路径来自 work 树枚举，**双向校验**：work 内 `path.relative` 不越界，目标在项目根内；拒绝符号链接越界。
- 应用前先 `state.snapshot('pre-ai-apply')`，任一步失败 `state.restore` 回滚并落 `ai.patch.failed`。
- 与事件流：`ai.patch.ready`（diff 可看）、`ai.patch.applied`（含文件清单 + checkpointSeq）、`ai.patch.failed`、`ai.patch.discarded`。

**实现形态**
- `work.diff`：遍历 work 树与真项目（均排除 `.gamemagic`、`node_modules`、`dist`），按 `path` 比对：
  - 仅 work 有 → `status:'added'`
  - 仅真项目有 → `status:'deleted'`
  - 都有但内容不同 → `status:'modified'`，生成 unified 文本（仅展示）
  - 二进制（含 NUL 字节/非 UTF-8）→ `binary:true`，不生成 diff，apply 时按字节复制
  - 返回 `{ files: DiffFile[], stats:{added,modified,deleted} }`
- `work.apply`：
  1. 校验 `paths` 全部 ⊆ diff 文件集，且每个 `path` 通过 `assertWithin(projectRoot, path)`（拒绝 `..`、绝对路径、盘符、UNC、符号链接）。
  2. `state.snapshot('pre-ai-apply')` 记 `checkpointSeq`。
  3. 逐文件：写到同目录临时文件 `.tmp-<rand>` → `rename` 原子替换；删除类先移入备份目录。
  4. 全成功 → `ai.patch.applied`；任一失败 → `state.restore(checkpointSeq)` + `ai.patch.failed`，返回 `E_CONFLICT`/`E_INTERNAL`。
- `work.discard`：删 `work/<runId>`，落 `ai.patch.discarded`。

**契约**
```ts
interface DiffFile { path: string; status: "added"|"modified"|"deleted"; additions: number; deletions: number; unified: string; binary: boolean; sizeOld: number; sizeNew: number }
work.diff   { projectId, runId } -> { files: DiffFile[], stats }
work.apply  { projectId, runId, paths?: string[], mode?: "whole-file" } -> { applied: DiffFile[], checkpointSeq: number }
work.discard{ projectId, runId } -> { ok: true }
```

**判据**
- 构造 work 里含 `../../evil.txt` → `work.diff` 拒绝（`E_FS_ESCAPE`），不进入 apply。
- apply 后 `git status`/文件哈希等于 work 对应文件；运行项目看到效果（§7-6）。
- 人为让 apply 中途抛错 → `state.restore` 后文件哈希回到 apply 前，事件有 `ai.patch.failed`。

**风险**
- 文件级整替会丢失"用户在 apply 前的并发手改" → 用 `pre-ai-apply` snapshot + 冲突检测（真项目文件哈希 ≠ diff 生成时基线 → `apply_conflict`）。
- 二进制大文件复制成本 → 设单文件大小上限（如 5 MiB），超限拒绝并提示。

---

### Q7 redo 模型

**结论**
- `TaskState` 改为游标模型：`{ steps: string[]; index: number; checkpoints: Checkpoint[]; cursor: number }`。
- `checkpoints` 是**按时间追加的全量历史**（undo 不再 `pop`，见继承上下文 #15），`cursor` 指向"当前磁盘状态对应的 checkpoint"。
- `undo` 回退到 `cursor-1`；`redo` 前进到 `cursor+1`；undo 后再产生新操作 → **截断 `cursor+1..end`** 并删对应快照目录。

**语义**
- `checkpoints[k] = { seq, step, label }`，`seq` 是磁盘快照序号。
- 初始：新建项目时先 `snapshot('scaffold')` 作为 `checkpoints[0]`，`cursor=0`，`index=checkpoints[0].step`。
- `advance`：完成一步后 `snapshot(label)` → push → `cursor=last` → `index=step`。
- `undo`：`cursor>0` → `restore(checkpoints[cursor-1].seq)` → `cursor--` → `index=checkpoints[cursor].step` → 事件 `task.undo {fromStep,toStep}`。
- `redo`：`cursor < checkpoints.length-1` → `cursor++` → `restore(checkpoints[cursor].seq)` → `index=checkpoints[cursor].step` → 事件 `task.redo`。
- 截断：undo 后 `snapshot` 新操作时，`checkpoints = checkpoints.slice(0, cursor+1)`，并删除被截断 seq 的快照目录（避免孤儿）；再 push 新快照，`cursor=last`。
- `index` 与 `cursor` 不变式：**`index === checkpoints[cursor]?.step ?? 0`**；`index` 仅作展示/兼容，真相在 `cursor`。
- 撤销到 `cursor=0` 且 `checkpoints[0]` 为 scaffold → 是否 revoke 由模块决定；约定：撤销到 `cursor=0` 触发 `project.revoked`（保持 V0.1 行为，见 `core.ts:315-325`），但 **redo 仍可恢复**（checkpoints 未被清空），revoked 标记随 restore 的 config 一起回滚。

**契约**
```ts
interface TaskState { steps: string[]; index: number; checkpoints: Checkpoint[]; cursor: number }
interface Checkpoint { seq: number; step: number; label: string }
state.undo { projectId } -> { task: TaskState; restoredSeq: number; undoneStep: number }
state.redo { projectId } -> { task: TaskState; restoredSeq: number; redoneStep: number }
```

**判据**
- `undo → redo → undo` 后文件哈希与事件序列与预期一致（§7-7、`undo-redo.feature`）。
- 连续 undo 到底后 redo 能逐步恢复。
- undo 一次后做新操作 → `checkpoints.length` 截断、`redo` 报 `nothing to redo`。
- 重启 daemon 后 `task.json` 的 `cursor` 保留，redo 仍可用（游标持久化）。

**风险**
- checkpoint 全量目录复制成本随历史增长 → 保留"排除 node_modules/dist"（`checkpoints.ts:16-26`）并设历史上限（如 50，超出最旧归档）；列入 D 决策。

---

### Q8 部署凭据

**结论**
- 部署前先 `auth.tcb.ensure`：**先探测登录态，未登录才读凭据自动登录**，登录成功后缓存。
- 凭据读取顺序：`GM_TCB_API_KEY_ID`/`GM_TCB_API_KEY` 环境变量 → `~/.teo-credentials.json`（`secretId`/`secretKey`）（见继承上下文 #13）。
- 调用 `tcb login -k --apiKeyId <id> --apiKey <key>`（见继承上下文 #12），用 `node <tcb入口>` 直跑、`shell:false`、数组参数（沿用 `flow-deploy/index.js:131-137` 思路）。
- **密钥脱敏**：事件/日志/SSE/错误信息一律不落密钥；命令行不可避免（tcb 只认 `-k`），用 `windowsHide` + 日志 redact + 进程结束即清。

**实现形态**
1. `auth.tcb.status`：探测 `node <tcb> env list`（或等价只读命令）退出码 + stderr 是否含 `No valid identity` → `{loggedIn}`。
2. `auth.tcb.ensure`：
   - 若 `status.loggedIn` 且缓存未过期（默认 30 min）→ 返回 `{ok:true, method:'existing'}`，**不登录**。
   - 否则按顺序取凭据：env → `~/.teo-credentials.json`；校验 `secretId` 长度 36、`secretKey` 长度 32（见继承上下文 #13），不匹配给结构化 hint。
   - 执行 `tcb login -k`，**日志 redact**：`args` 里 `--apiKeyId/--apiKey` 值替换为 `***`。
   - 再探测 `status`；成功缓存 `{ok,at}`，返回 `method:'apikey'`。
   - 无凭据/登录失败 → `{ok:false, method:'none', hint}`，不抛裸密钥。
3. 模块随后 `proc.exec node <tcb> hosting deploy . /games/<id>/ -e <envId>`（参数数组）。

**契约**
```ts
auth.tcb.status { } -> { loggedIn: boolean; detail?: string }
auth.tcb.ensure { force?: boolean } -> { ok: boolean; method: "existing"|"apikey"|"none"; hint?: string }
```
失败 hint 文案包含：查过的路径、可用环境变量名、长度校验结果（不打印值）、"请确认 tcb 可用"。

**判据**
- 已有登录态 → `auth.tcb.ensure` 不触发 login（调用计数=0）。
- 清空登录态 + 合法 `~/.teo-credentials.json` → 自动 login → 部署 `ok:true`（§7-8）。
- 凭据缺失/长度错 → 返回 `ok:false` + 含路径的 hint，UI 红字，不崩、不泄露密钥。
- 事件流里 grep `secretKey` 值 = 0。

**风险**
- `--apiKey` 进命令行 → 本机其它进程可读进程表；`windowsHide` 只隐藏窗口不隐藏 argv。缓解：优先复用已有登录、缩短窗口、脱敏日志；根治需"直接写 tcb 认证文件"（§8 D14，待验证格式）。
- 凭据文件权限未校验 → 读取前检查是否 world-readable（Windows ACL 难，先告警）→ §9。

---

### Q9 构建链

**结论**
| 工具 | 管什么 | 现状 → 目标 |
|---|---|---|
| `tsrs` | **类型检查**（`--noEmit`），覆盖所有包 | 保留并加入 `gm-protocol`（`package.json:16`） |
| `webpack` | **模组打包**：`src/index.ts` → `dist/static/js/main.js`（ESM） | 新增；对齐 GTS-Play（见继承上下文 #1） |
| `tsx` | **daemon 直接跑 TS**（dev/start） | 保留 `node --import tsx ...`（`package.json:13`） |
| `esbuild` | **模板 `server.ts` 编译** + UI 构建（若不用 Vite） | 新增 `build:templates`：`server.ts → server.js` |
| `Vite` | UI 外壳 dev(5173)/build | 见 §8 D15（现状 `build.mjs` 与继承上下文 #18 表述有出入） |

**产物与编译时机**
- 模组：构建期 `yarn build:mods`（webpack 多入口）→ 产物 `dist/static/js/main.js`；**产物 JS 允许**（D6，浏览器只能跑 JS）。
- 模板：`templates/game-scaffold/server.ts` 为**源码**；`yarn build:templates` 在构建期编译为 `server.js`；`flow-new-game` 拷模板时同时带 `server.ts`（源码）+ `server.js`（产物）；`flow-run-game` 执行 `node server.js`。**不在每次建项目时编译**（避免依赖项目内工具链）。
- daemon：`tsx` 直接跑，无独立产物。

**根 `package.json` scripts 变化**
```jsonc
{
  "prestart": "yarn build:ui && yarn build:mods && yarn build:templates",
  "start": "node --import tsx packages/gm-daemon/src/index.ts",
  "build:ui": "yarn workspace gm-ui build",
  "build:mods": "webpack --config webpack.mods.config.cjs",   // 多入口
  "build:templates": "esbuild templates/game-scaffold/server.ts --platform=node --format=cjs --outfile=templates/game-scaffold/server.js",
  "typecheck": "tsrs -p packages/gm-protocol/tsconfig.json --noEmit && ...（各包）",
  "test": "jest --config jest.config.cjs --runInBand",
  "test:e2e": "playwright test"
}
```
- 删除 `verify:flow` / `verify:e2e`（被 Playwright 取代，见 Q12）。

**判据**
- `yarn build:mods` 后 4 个 `dist/static/js/main.js` 存在。
- `yarn build:templates` 后 `templates/game-scaffold/server.js` 存在；`node templates/game-scaffold/server.js` 能起服务。
- `yarn typecheck` 0 错误（含 `gm-protocol`）。

**风险**
- webpack 多入口配置复杂、与 Vite 共存 → 模组统一 webpack、UI 统一 Vite，避免交叉；见 D15。
- `server.js` 产物若被 gitignore，未构建就建项目会缺文件 → `prestart` 强制构建 + 建项目时检测缺失给 hint。

---

### Q10 测试分层落地

**结论**
| 层 | 工具 | 覆盖 |
|---|---|---|
| L1 单测 | jest + ts-jest | `normalizeTrace`、游标 undo/redo、`assertWithin` 路径守卫、`proc` 白名单、manifest 校验、凭据加载/redact、diff 头解析 |
| L2 feature+steps | **jest-cucumber**（已在 devDeps `package.json:27`） | 6 个 `.feature` 与 steps 一一对应，起真实 daemon（临时端口）+ 真实临时目录跑真链 |
| UI 快照 | **`@testing-library/react` + jsdom**（`jest-environment-jsdom`） | `ui-states.feature` 对应状态的 `toMatchSnapshot()` |
| E2E | **Playwright**（chromium） | 1 条主链路：加载模组→建项目→AI 改→应用→运行→看到效果 |

**L2 如何跑真链**
- `beforeAll`：用 `createApp()` 在 `127.0.0.1:0` 起临时 daemon，`GM_PROJECTS_DIR` 指向 `os.tmpdir()` 随机目录。
- hermes 场景：默认用**测试桩 hermes**（写一个临时 `state.db` + 副本文件），标 `@live` 的场景仅在 `GM_HERMES_LIVE=1` 时真跑；两种都注册为 scenario，保证"场景数 == 测试数"（skip 但仍计数）。
- 每个 `.feature` → 同名 `*.steps.test.ts`，用 `defineFeature(feature, test => ...)`。

**UI snapshot 库**
- `@testing-library/react` 渲染外壳/面板 → `expect(container.firstChild).toMatchSnapshot()`；jsdom 环境。
- 快照目录 `packages/gm-ui/src/**/__snapshots__/`。

**Playwright（Windows）启动**
- `npx playwright install chromium` 一次性安装。
- `playwright.config.ts` 用 `webServer: { command: "node --import tsx packages/gm-daemon/src/index.ts", url: "http://127.0.0.1:43100/api/health", reuseExistingServer: false }`；不经过 shell，避免 `.cmd` 问题。
- `use: { baseURL, trace: "on-first-retry" }`；`PW_TEST_HTML_REPORT_OPEN=never`。

**判据**
- `grep -c "Scenario:" specs/*.feature` 与对应 `scenario(` 数相等（§7-9）。
- `yarn test` 的 feature suites 全绿；UI `__snapshots__` 文件存在。
- `yarn test:e2e` 至少 1 条 chromium 绿。

**风险**
- 真 hermes 环境依赖重、易 flaky → `@live` 门控 + 桩替代；CI 默认不跑 hermes 真链（D18）。
- Windows 上 Playwright 需下载浏览器，离线环境失败 → 文档写明前置。

---

### Q11 安全边界

**结论**
- `fs.*` 越界：统一 `PathRef` + `assertWithin`（`path.resolve` + `path.relative`），拒绝绝对路径、`..`、盘符、UNC、`\\?\`、NUL；对符号链接取 `realpath` 后再校验，或直接拒绝 symlink。
- `proc.*` 白名单：`cmd ∈ {node, tcb, hermes}`，仅取 basename、拒绝含路径分隔符；**参数必须 string 数组、`shell:false`**；cwd 必须是允许根；env 走白名单；强制超时与输出上限。
- hermes 诚实声明：**`-z` 自动绕过 approvals、`--safe-mode` 不限制写盘**（继承上下文 #7/#8），副本机制**挡不住 hermes 写副本之外的绝对路径**；V0.2 只能做到"不直接污染真项目 + 只把 diff 写回"，**不是安全沙箱**。

**实现形态**
- `assertWithin(root, relPath)`：`relPath` 若为绝对路径/含 `..` 段/含 `:`（盘符）→ 抛 `E_FS_ESCAPE`；`resolved=path.resolve(root,rel)`；`relative(root,resolved)` 必须 `''` 或不以 `..` 开头且非绝对；`fs.realpathSync` 再判一次；Windows 下大小写归一比较。
- PathRef 根白名单：`project`（读写）、`template`（只读）、`work`（读写，限定 `<project>/.gamemagic/work`）。各根独立校验。
- `proc` 守卫：`ALLOWED_CMDS = new Set(['node','tcb','hermes'])`；`cmd.split(/[\\/]/).pop()` 必须在集合内且原串不含分隔符（禁 `C:\evil\node` 之类混淆）；args 逐项 `typeof === 'string'` 且长度上限；`cwd` 走 `assertWithin`；`spawn(cmd,args,{shell:false})`；`timeoutMs` 默认 120s / hermes 600s；stdout/stderr 截断。
- Token + Origin + 方法白名单（Q1）。
- apply 路径守卫复用 `assertWithin(projectRoot, path)`；拒绝 symlink 目标。

**诚实声明（写入 README/§9）**
- hermes 在副本里跑，但**没有 OS 级隔离**；它能写 `~`、`C:\` 等任意位置。V0.2 不承诺防住越权写盘。
- **V0.2 缓解方向**：提示词强约束"只在当前目录修改"；只采纳 work 树内 diff；对 apply 做根内校验；未来用容器 / Windows Sandbox / 受限用户 / 文件 ACL 打开 `-z` 进程（D 决策）。

**判据**
- 越界 PoC（`../x`、`..\\x`、`C:\\x`、`\\\\server\\share`、symlink→外部）全部 `E_FS_ESCAPE`。
- `proc.exec cmd='powershell'` → `E_SPAWN_DENIED`；`cmd='C:\\Windows\\System32\\cmd.exe'` → 拒绝；`args` 含 `& | ;` 因无 shell 不产生注入副作用。
- daemon 源码无 `shell:true`（grep 为 0）。

**风险**
- 白名单内的 `node` 仍可执行任意 JS（如 `node -e`）→ 原语层面无法防；依赖"模组可信 + Token + 只在本机"。列入 §9。
- `tcb`/`hermes` 自身网络/文件行为不受控。

---

### Q12 迁移策略

**结论**
- **删除**：`platform-modules/*/index.js`（CJS）与 `templates/game-scaffold/server.cjs`（源码转 TS）。
- **重写**：`scripts/verify-flow.mjs` → Playwright；`scripts/verify-e2e.mjs` → Playwright；`scripts/verify-skeleton.mjs`、`verify-kernel-boundary.mjs` 保留但更新词表/路径。
- **保留并改**：`create-errors.test.ts`、`security.test.ts`、`deploy-cli.test.ts`、`state.test.ts`、`checkpoint.test.ts`、`events.test.ts`（按新 RPC/游标调整）。
- **一次性切换开关**：不长期双轨；迁移窗口内可用 `GM_ARCH=v01|v02` 让 daemon 选择旧 REST 路由表（仅过渡一版，V0.3 删除）。默认 `v02`。

**改动清单与顺序（每步可回退点）**

| 步 | 改动 | 回退点 |
|---|---|---|
| 1 | 新增 `gm-protocol`（类型/常量/stage/normalizeTrace） | 纯新增，删除即可 |
| 2 | `gm-kernel` 改游标模型 + 事件类型扩展，补 `state.test.ts` | git revert 该提交，task.json 兼容读取 |
| 3 | daemon 新增 RPC 路由与原语（fs/proc/state/work/hermes/auth/sys），旧 REST 保留在 `GM_ARCH=v01` | 切回 `GM_ARCH=v01` |
| 4 | 4 个前端模组 `src/index.ts` + webpack 产物；旧 `index.js` 标记 deprecated | 旧 `index.js` 暂留一个提交周期 |
| 5 | `gm-ui` 接入 mod-host + AI 面板 + 撤销/重做 | UI 功能开关 `GM_UI_HOST=0` 回旧面板 |
| 6 | 删除旧 `index.js`/`server.cjs`，脚本改 Playwright，`GM_ARCH` 默认 v02 | git revert / 切 `GM_ARCH=v01` |
| 7 | 删除 `GM_ARCH` 兼容与 `gm-shared`（下一版本） | 版本回滚 |

**旧测试去留**

| 测试 | 处置 |
|---|---|
| `create-project.feature` | 由 `module-loading` / `rpc-primitives` 覆盖，删除 |
| `create-project.test.ts` / `create-errors.test.ts` | 改为经 RPC 建项目，保留断言意图 |
| `security.test.ts` | 保留并扩：Origin/Token/路径/进程白名单 |
| `deploy-cli.test.ts` | 改为 `auth.tcb.ensure` + 真执行 tcb 版本探测 |
| `state.test.ts` | 重写为游标 undo/redo |
| `checkpoint.test.ts` / `events.test.ts` | 基本保留 |
| `scripts/verify-*.mjs` | flow/e2e 改 Playwright；skeleton/boundary 更新 |

**判据**
- `git ls-files "platform-modules/*/index.js"` 为空（迁移完成后）。
- `GM_ARCH=v01` 能起旧 REST、`v02` 走 RPC（过渡期）。
- `yarn test` 全绿；`yarn test:e2e` 1 绿。

**风险**
- 一次性切换窗口内新旧并存易混淆 → 用 `GM_ARCH` 明确 + 文档；避免同一 commit 同时改构建与逻辑。

---

## 4. 契约清单

### 4.1 RPC 方法表

> 所有方法都带 `modId`（权限网关用）。`PathRef`：`{ root:"project"|"template"|"work", projectId?:string, runId?:string, path:string }`。

| 方法 | 参数 | 返回 | 主要错误 |
|---|---|---|---|
| `fs.stat` | `{ref:PathRef}` | `{kind:"file"|"dir",size,mtimeMs}` | `E_FS_ESCAPE`,`E_NOT_FOUND` |
| `fs.list` | `{ref:PathRef}` | `{entries:{name,kind,size}[]}` | `E_FS_ESCAPE` |
| `fs.read` | `{ref,encoding?,maxBytes?}` | `{content,encoding,truncated,size}` | `E_FS_ESCAPE`,`E_PAYLOAD_TOO_LARGE` |
| `fs.write` | `{ref,content,encoding?,createDirs?}` | `{bytes}` | `E_FS_ESCAPE` |
| `fs.mkdir` | `{ref,recursive?}` | `{ok:true}` | `E_FS_ESCAPE` |
| `fs.rm` | `{ref,recursive?}` | `{ok:true}` | `E_FS_ESCAPE` |
| `fs.copy` | `{from:PathRef,to:PathRef,overwrite?,exclude?}` | `{files:number}` | `E_FS_ESCAPE` |
| `proc.exec` | `{cmd,args:string[],cwd:PathRef,env?,timeoutMs?,maxOutputBytes?}` | `{exitCode,signal,stdout,stderr,durationMs,timedOut}` | `E_SPAWN_DENIED`,`E_TIMEOUT` |
| `proc.spawn` | `{cmd,args,cwd,env?}` | `{jobId,pid}` | `E_SPAWN_DENIED` |
| `proc.poll` | `{jobId}` | `{status,exitCode?,pid,stdoutTail,stderrTail}` | `E_NOT_FOUND` |
| `proc.kill` | `{jobId,tree?}` | `{ok:true}` | `E_NOT_FOUND` |
| `proc.logs` | `{jobId,sinceSeq?}` | `{chunks:{seq,stream,text,ts}[]}` | `E_NOT_FOUND` |
| `state.snapshot` | `{projectId,label,step?}` | `{seq,label,step}` | `E_FS_ESCAPE` |
| `state.restore` | `{projectId,seq}` | `{ok:true,seq}` | `E_NOT_FOUND` |
| `state.checkpoints` | `{projectId}` | `Checkpoint[]` | — |
| `state.task.get` | `{projectId}` | `TaskState|null` | — |
| `state.task.put` | `{projectId,task}` | `TaskState` | `E_BAD_REQUEST` |
| `state.advance` | `{projectId}` | `TaskState` | `E_CONFLICT` |
| `state.undo` | `{projectId}` | `{task,restoredSeq,undoneStep}` | `E_CONFLICT` |
| `state.redo` | `{projectId}` | `{task,restoredSeq,redoneStep}` | `E_CONFLICT` |
| `state.events.append` | `{projectId,type,payload,actor?}` | `GmEvent` | `E_BAD_REQUEST` |
| `state.events.list` | `{projectId}` | `GmEvent[]` | — |
| `work.create` | `{projectId,runId?}` | `{runId,baseDir,files}` | `E_FS_ESCAPE` |
| `work.diff` | `{projectId,runId}` | `{files:DiffFile[],stats}` | `E_FS_ESCAPE`,`E_NOT_FOUND` |
| `work.apply` | `{projectId,runId,paths?,mode?}` | `{applied:DiffFile[],checkpointSeq}` | `E_FS_ESCAPE`,`E_CONFLICT` |
| `work.discard` | `{projectId,runId}` | `{ok:true}` | `E_NOT_FOUND` |
| `work.list` | `{projectId}` | `{runId,createdAt,files}[]` | — |
| `hermes.status` | `{}` | `{available,version}` | — |
| `hermes.run` | `{projectId,prompt,timeoutMs?}` | `{runId,sessionId?,exitCode,timedOut,messages,classification}` | `E_HERMES_UNAVAILABLE`,`E_TIMEOUT` |
| `hermes.sessions` | `{cwd,sinceTs?,excludeIds?}` | `SessionRow[]` | `E_HERMES_UNAVAILABLE` |
| `hermes.messages` | `{sessionId,limit?}` | `RawMessage[]` | `E_HERMES_UNAVAILABLE` |
| `auth.tcb.status` | `{}` | `{loggedIn,detail?}` | `E_HERMES_UNAVAILABLE` |
| `auth.tcb.ensure` | `{force?}` | `{ok,method,hint?}` | `E_AUTH_REQUIRED` |
| `sys.health` | `{}` | `{ok,versions:{node,daemon,protocol},hermes,tcb}` | — |
| `sys.describe` | `{}` | `{protocolVersion,methods:string[]}` | — |

**非 RPC 路由**

| 路由 | 方法 | 用途 |
|---|---|---|
| `/api/rpc` | POST | RPC 入口 |
| `/api/stream` | GET | SSE（event/proc/ai） |
| `/api/mods` | GET | 模组 manifest 列表 + `entryUrl` |
| `/api/health` | GET | 兼容健康检查 |
| `/mods/<id>/*` | GET | 模组静态产物（`dist/`，越界校验） |
| `*` | GET | UI 静态托管 |

### 4.2 `gm-protocol` 类型（签名）

```ts
export const GM_PROTOCOL_VERSION = "0.2.0";
export const META_DIR = ".gamemagic";
export const STAGES = { analyze:"分析", plan:"规划", edit:"编辑", verify:"校验", done:"完成" } as const;
export type StageKey = keyof typeof STAGES;

export const RPC = { fs:{...}, proc:{...}, state:{...}, work:{...}, hermes:{...}, auth:{tcb:{...}}, sys:{...} } as const;
export const ERROR_CODES = { E_BAD_REQUEST:400, E_UNAUTHORIZED:401, E_FORBIDDEN:403, E_NOT_FOUND:404, E_METHOD_NOT_FOUND:404, E_CONFLICT:409, E_PAYLOAD_TOO_LARGE:413, E_TIMEOUT:408, E_FS_ESCAPE:403, E_SPAWN_DENIED:403, E_HERMES_UNAVAILABLE:503, E_AUTH_REQUIRED:401, E_INTERNAL:500 } as const;

export type PathRoot = "project" | "template" | "work";
export interface PathRef { root: PathRoot; projectId?: string; runId?: string; path: string }

export interface GmEvent { seq:number; v:1; ts:string; actor:string; type:GmEventType; payload:Record<string,unknown> }
export type GmEventType =
  | "task.started" | "task.done" | "task.undo" | "task.redo" | "step.done"
  | "project.created" | "project.revoked"
  | "run.started" | "run.stopped"
  | "deploy.started" | "deploy.done" | "deploy.failed"
  | "error.create" | "error.run" | "error.deploy" | "error.rpc"
  | "ai.run.started" | "ai.run.finished" | "ai.run.failed"
  | "ai.patch.ready" | "ai.patch.applied" | "ai.patch.failed" | "ai.patch.discarded";

export interface ModuleManifest {
  id:string; kind:string; layer:string; version:string;
  protocol:string; protocolRange:string; format:"esm";
  entry:string; exports:string[]; permissions:string[];
  params?:Record<string,unknown>;
  ui?:{ action?:boolean; panel?:string|null };
}

export interface TaskCheckpoint { seq:number; step:number; label:string }
export interface TaskState { steps:string[]; index:number; checkpoints:TaskCheckpoint[]; cursor:number }

export interface RawMessage { id:string; role:"user"|"assistant"|"tool"|"system"; content:string|null;
  reasoning:string|null; reasoningContent:string|null; reasoningDetails:unknown;
  toolCalls:unknown; toolName:string|null; displayKind:string|null; ts:string }
export interface RawChunk { role:RawMessage["role"]; kind:"reasoning"|"content"|"tool_call"|"tool_result"; text:string; toolName?:string; ts:string }
export interface StageSegment { stage:StageKey; title:string; summary:string; startTs:string; endTs:string; messageIds:string[]; raw:RawChunk[]; confidence:"high"|"low" }
export interface AiTrace { runId:string; sessionId:string; stages:StageSegment[]; input:RawChunk[]; truncated:boolean }
export function normalizeTrace(messages: RawMessage[]): AiTrace; // 纯函数

export interface DiffFile { path:string; status:"added"|"modified"|"deleted"; additions:number; deletions:number; unified:string; binary:boolean; sizeOld:number; sizeNew:number }
export interface RpcError { code:keyof typeof ERROR_CODES; message:string; details?:unknown }
```

### 4.3 manifest schema

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 唯一，`^[a-z0-9-]+$` |
| `kind` | string | 是 | `platform-flow` / `game-mod` / `platform-ui` |
| `layer` | string | 是 | `platform` / `game` |
| `version` | semver | 是 | 模组版本 |
| `protocol` | string | 是 | 固定 `gm-protocol` |
| `protocolRange` | semver range | 是 | 宿主校验兼容 |
| `format` | `"esm"` | 是 | 仅 ESM |
| `entry` | string | 是 | `./dist/static/js/main.js` |
| `exports` | string[] | 是 | `["activate","deactivate"]` |
| `permissions` | string[] | 是 | RPC 前缀，如 `["fs.*","state.*"]` |
| `params` | object | 否 | 流程参数（`action`/`label`） |
| `ui` | object | 否 | `{action?:boolean,panel?:string}` |

### 4.4 事件类型全集

- 任务：`task.started`、`task.done`、`task.undo`、`task.redo`、`step.done`
- 项目：`project.created`、`project.revoked`
- 运行：`run.started`、`run.stopped`
- 部署：`deploy.started`、`deploy.done`、`deploy.failed`
- 错误：`error.create`、`error.run`、`error.deploy`、`error.rpc`
- AI：`ai.run.started`、`ai.run.finished`、`ai.run.failed`、`ai.patch.ready`、`ai.patch.applied`、`ai.patch.failed`、`ai.patch.discarded`

> 事件仍走"每项目按天 jsonl + seq 续号 + 单一写入口 `appendEvent` + SSE 广播"（见继承上下文 #17），不破坏 V0.1 存储形态。

---

## 5. 迁移计划

见 Q12 表。补充**顺序原则**：先加（协议/原语/新模组）→ 再切（UI/路由）→ 后删（旧代码/旧脚本），任何一步 `git revert` 都能回到可用态；`GM_ARCH=v01|v02` 作为过渡开关，V0.3 移除。

**回退点汇总**
- `GM_ARCH=v01`：daemon 走旧 REST + 旧流程模组。
- `GM_UI_HOST=0`：UI 回 V0.1 四面板。
- 旧 `platform-modules/*/index.js` 保留一个提交周期再删。
- `gm-shared` 保留一版薄 re-export 再删（D16）。

---

## 6. Delta Specs 索引

| 文件 | 覆盖 | 场景清单 |
|---|---|---|
| `specs/module-loading.feature` | 前端模组加载/运行 | 列出并加载全部平台模组；manifest 协议不兼容拒绝；缺 dist 产物报错；`import()` 加载 ESM 入口；模组拿到项目上下文与 RPC；越权 permission 拒绝；浏览器真实请求并执行 bundle；卸载释放订阅 |
| `specs/rpc-primitives.feature` | daemon 原语 + 越界拒绝 | 根内读写成功；`../` 拒绝；绝对路径/盘符/UNC 拒绝；symlink 越界拒绝；proc 白名单放行 node/tcb/hermes；拒绝 powershell/路径形式；数组参数无 shell 注入；请求体过大 413；外源 Origin 403；未知方法 404；方法集快照 |
| `specs/ai-edit-flow.feature` | hermes 副本改 → patch → 应用 | 副本创建排除 meta；hermes 真跑并定位会话；思考归一化 5 阶段；无变更；超时杀进程；并发两次不串会话；找不到会话分类；apply 路径越界拒绝；apply 失败回滚；discard 清理 |
| `specs/undo-redo.feature` | 撤销/重做往返 | undo→redo→undo 文件与事件一致；redo→undo；多次 undo/redo；undo 后新操作截断 redo；撤销到基线触发 revoked 且可 redo；重启保留游标；无可撤销报错；无可重做报错 |
| `specs/deploy-credentials.feature` | 免手工登录部署 | 已登录不重复登录；缺登录读凭据自动登录成功部署；凭据缺失给 hint；凭据长度错给 hint；环境变量优先；密钥不落事件/日志；登录失败降级不崩；并发部署复用缓存 |
| `specs/ui-states.feature` | UI 状态（快照依据） | 初始加载态；空列表；有项目列表；AI 运行中 stage 展示；原文默认折叠/可展开；patch 审阅态；部署失败红条 + hint；undo/redo 按钮禁用态；快照文件存在 |

---

## 7. 验收判据表（⑥ 九条，可机械检查）

> 命令以 Windows PowerShell 为主；`$root = "D:\Github\GameMagic"`。

| # | 判据 | 可跑命令 / 断言 | 通过条件 |
|---|---|---|---|
| 1 | 源码 TS：`platform-modules/*/src/**` 无 `.js` | `Get-ChildItem -Recurse "$root\platform-modules" -Filter *.js | Where-Object { $_.FullName -notmatch '\\dist\\' -and $_.FullName -match '\\src\\' }` | 结果为空；且 `git ls-files "platform-modules/*/src/*.js"` 为空 |
| 2 | 模组产物存在且被浏览器加载 | `Test-Path "$root\platform-modules\flow-new-game\dist\static\js\main.js"`；Playwright：断言对 `/mods/flow-new-game/dist/static/js/main.js` 的响应 200 且 `window.__GM_MOD_HOST__.activated` 含 id | 文件存在 + Playwright 绿 |
| 3 | daemon 无流程逻辑 | `git -C $root grep -nEi "new-game|deploy|flow" -- packages/gm-daemon/src` | 无匹配（0 行） |
| 4 | hermes 真跑 | 真跑 `flow-ai-edit` 后，用 node 读 `~/.hermes/state.db`：`SELECT id,cwd FROM sessions WHERE cwd=?` 命中 `<workDir>`；`SELECT count(*) FROM messages WHERE session_id=? AND (reasoning IS NOT NULL AND reasoning<>'' OR reasoning_content IS NOT NULL AND reasoning_content<>'')` | 会话命中 + reasoning 计数 ≥1 |
| 5 | 归一化展示 | Playwright：AI 面板 5 个 stage 文本按序含 分析/规划/编辑/校验/完成；`details` 默认 `open=false`，点击后可见 reasoning | 断言通过 |
| 6 | patch 应用只在根内且可见效果 | `work.diff` 后断言所有 `path` 满足 `!path.isAbsolute && !path.includes('..')`；apply 后 Playwright 点运行，iframe 正文含 AI 修改后的文本 | 断言通过 |
| 7 | undo→redo→undo 往返 | `yarn test -- -t "undo-redo"`（`undo-redo.feature` steps）比对三次的文件哈希 + `state.events.list` 序列 | 哈希与事件一致 |
| 8 | 部署免手工登录 | 清登录态 + 放合法 `~/.teo-credentials.json`，跑 `deploy-credentials.feature`；断言 `ok:true` 且事件无 `secretKey` 值 | 部署成功且无泄露 |
| 9 | 测试分层 | `@(Select-String -Path "$root\笔记\项目文档\changes\2026-12-08-v02-arch\specs\*.feature" -Pattern 'Scenario:').Count` == 对应 steps `scenario(` 数；`Test-Path ...\__snapshots__`；`yarn test:e2e` | 场景数相等 + snapshot 存在 + Playwright ≥1 绿 |

> 补充机器门禁：`verify-kernel-boundary.mjs` 词表加入 `fs|proc|hermes|tcb|work` 的**误用**检测（kernel 不应出现），并保留 V0.1 的拆分规避检测。

---

## 8. 待拍板决策表（D10 起）

| ID | 决策点 | 推荐 | 影响 Q |
|---|---|---|---|
| D10 | 是否给每个模组发 per-mod capability token（服务端细粒度鉴权） | 推荐 V0.3 做；V0.2 先用"全局 Token + 客户端 permissions + 服务端方法白名单" | Q1/Q2/Q11 |
| D11 | 读 `state.db` 的实现：`node:sqlite`（Node 22 实验） / `better-sqlite3` / 子进程 | 推荐 `node:sqlite`（零依赖、只读），失败回退 `better-sqlite3` | Q4 |
| D12 | apply 单位最终确认：文件级整替（推荐）vs unified 精确补丁 | 文件级整替 + 冲突哈希检测 | Q6 |
| ~~D13~~ | ~~work 副本位置~~ → **已定（bot 决定，实现细节，不占拍板名额）**：项目内 `<project>/.gamemagic/work/<runId>/`，复制时排除 `.gamemagic` 自身；`.gamemagic` 已在 `.gitignore`，不污染 git，项目自包含 | — | Q4/Q6 |
| D14 | tcb 密钥传递：`login -k`（已知泄露面）vs 直接写 tcb 认证文件 | 先 `login -k` + 脱敏；并行验证写认证文件格式后再切 | Q8 |
| D15 | `gm-ui` 构建工具：Vite（继承上下文 #18）vs 保留现 `build.mjs`(esbuild) | 推荐 Vite（与 #18 一致、dev 5173 已有白名单） | Q9 |
| D16 | `gm-shared` 去留：合并进 `gm-protocol` vs 保留薄 re-export 一版 | 推荐保留一版 re-export 过渡，V0.3 删除 | Q3/Q12 |
| D17 | 旧 REST 兼容开关 `GM_ARCH=v01` 保留多久 | 推荐仅过渡一版，V0.3 移除 | Q12 |
| D18 | hermes 真跑测试是否进 CI | 推荐默认 `@live` 跳过，手动/夜间跑 | Q10 |
| D19 | checkpoint 历史上限与归档策略（防无限复制） | 推荐 50 个上限，超出归档最旧 | Q7 |
| D20 | AI 编辑是否做成第 4 个前端模组 `flow-ai-edit`（推荐）还是并入 UI 面板 | 推荐独立模组（逻辑在模组、daemon 只原语） | Q2/Q4 |
| **D21** | daemon 是否同时暴露 MCP server | **A（用户已拍）**：HTTP(浏览器) + MCP(hermes) 双通道，同一套能力与守卫 | Q1/Q11 |
| **D22** | 本地版交付物 | **A（用户已拍）**：单文件 exe（Node SEA，~45–60MB）双击即用 | Q9 |
| **D23** | 是否引入 Electron | **C（用户已拍）**：现在不做；需要时加"壳"（只加载 127.0.0.1，逻辑不进壳） | Q9 |
| **D24** | Agent 抽象与实现顺序 | **A（用户已拍）**：抽象 `AgentAdapter`，V0.2 只 Hermes，V0.3 加 DirectAPI | Q4 |
| **D25** | 无 AI 降级档 | **B（用户已拍）**：不做（纯模板直出不是卖点） | — |
| **D26** | 用户端质量闸 | **A（用户已拍）**：四道闸（流程/测试/审核/回归）不可跳过 + 失败自动回退 | Q10 |
| **D27** | 沉淀形态（跨 agent） | **A（用户已拍）**：只用 AGENTS.md + rules/ + scripts/ + specs/，不依赖 agent 私有特性 | Q10 |
| **D28** | 判定标准归属 | **A（用户已拍）**：场景/断言/审核规则/门禁阈值/方案结构必须来自平台预置或模板，AI 只填参数 | Q5/Q10 |
| **D29** | 回归场景来源 | **A（用户已拍）**：三层（能力层模块作者写 / 项目层自动派生 / 变更层模板填值）+ spec-sanity-check | Q10 |
| **D30** | agent 交付路径 | **A（用户已拍 2026-12-08）**：**V0.2 就内置**——首启探测已装（有则复用，含其 key/记忆）；无/版本老则按需下载 ~97MB 到 `<GameMagic>/agent/` | Q4 |
| **D31** | 已有 hermes 的冲突处理 | **A（用户已拍）**：探测优先 + 内置用独立 `HERMES_HOME=<GameMagic>/.agent-home/` + 版本门槛检查 | Q4 |
| **D32** | 本地版打包形态 | **A（用户已拍，已修正）**：**绿色便携版**（`runtime/node.exe` 自带，可复用为通用 node）；**不用 Node SEA**（SEA 的 exe 不能当 node 用）；体积实测 ~90MB | Q9 |
| **D33** | 模型门槛 | **A（用户已拍）**：**不设"强模型"门槛**——把自由度压到最小（schema 校验/规则表/步骤写死），模型只需"能按格式填内容" | Q5 |
| **D34** | 模型冒烟验证 | **A（用户已拍）**：首启跑一次最小改动，验证"你的 key+模型能跑通平台流程"；失败明确报错 | Q4 |
| **D38** | Agent 笼子（输入限制 + 输出校验） | **A（用户已拍 2026-12-08）**：进门限死（scope/只读机制代码/锁依赖/标准来自平台/不能跳步）+ 出门七道检测（结构/范围/机制/依赖/类型/运行/测试），全过才 apply，不过自动回退并报"卡在哪一道" | Q4/Q5/Q11 |
| ~~D35~~ | ~~模型分级路由（L0/L1/L2 选不同模型）~~ | ❌ **撤回（用户 2026-12-08：「算了，不用本地模型或者免费模型了」）** | — |
| ~~D36~~ | ~~本地模型接入（Ollama/llama.cpp）~~ | ❌ **撤回（同上）** | — |
| ~~D37~~ | ~~context 裁剪（为适配弱模型）~~ | ⚠️ **降级保留**：仅作省 token 的常规优化，不为适配弱模型 | Q5 |

| ~~D39~~ | ~~「骨架族」自动生长~~ | ❌ **撤回（用户 2026-12-09）**：我们的**架构由平台统一规定**（一套模组架构适配所有游戏类型，是"万能公式"），**架构本身不分化**，不存在"需要自动长出不同骨架"的场景。OpenGame 的 Template Skill 是在补它自己"架构不统一、必须按物理制度分 5 族"的短板，我们不缺这个。**若将来要保留弱化变体，只有"模组配方库"**（记录"某类游戏通常装配哪些模组"，属**内容配方**不属架构），价值小，V0.3 再议 | — |
| **D40** | 「失败知识库」：agent 能不能自动长修法 | **A（用户 2026-12-09 定向）**：**做「失败知识库」，但 agent 只报不改**——① 收集/复用自动 ② 判定/执行/升级**全在平台/人手里**（详见 §12.8）③ 只覆盖**环境摩擦型**失败（依赖/路径/端口/资产/工具链），不覆盖"AI 自由发挥型"（那类由笼子+流程压死）④ **先只做"错误签名→已验证修法"缓存**；Generalizer 自动升门禁**暂不做**，等实测失败率再决定 | Q10 |
| **D41** | 「能力模组」是否自动生长 | **C（否决）**：**永不自动长**。能力自动长 = 未经审核的代码进共享池，违反「不能污染共享」红线。能力只能「自动**候选** → 机审 → 入库」 | Q5/Q10 |
| **D42** | `ModuleManifest` 是否引入 `extensionPoints` + `doesNotAssume` | **A（推荐）**：**V0.2 补 schema 字段（不强制填）**，V0.3 强制。shape 照 OpenGame `manifest.json`：明确枚举「允许你动的 N 个点」+ 明确声明「平台不预设什么」 | Q1/Q2 |
| **D43** | `capability-rules.json` 是否改为「正面清单」形态 | **A（推荐）**：**V0.2 补**——从「只写禁止」改为 `{需求关键词 → 现成能力 + 调用参数}` 的正面对照（学 OpenGame `template_api.md` §10 的 14 条反自创清单）。正面清单比禁令有效 | Q5 |
| **D44** | 门禁形态是否引入「执行前校验」（Proactive） | **A（推荐）**：**V0.3 做**——现有七道全是执行后（Reactive）；补一层「提交前一致性检查」（资产 key / 配置字段 / 场景注册 / hook 名白名单） | Q10 |

---

## 9. 已知限制与风险

1. **hermes 越权写盘（最高）**：`-z` 自动绕过 approvals、`--safe-mode` 不限制写（继承上下文 #7/#8）。副本只保证"真项目不被直接改"，**挡不住 hermes 写 `~`、其它盘符、绝对路径**。V0.2 缓解：提示词约束 + 只采纳 work 树 diff + apply 根内校验；根治需 OS 级隔离（容器/Windows Sandbox/受限用户/ACL），列入 D 类。
2. **并发两次 AI 修改**：用不同 `runId`/`workDir` + `cwd` 定位会话隔离；但若用户对**同一真项目**先后 apply，需冲突检测（`pre-ai-apply` snapshot + 基线哈希）。同一真项目同时两个 apply 需串行化（daemon 按 projectId 加锁，D 决策）。
3. **Windows 路径**：盘符大小写、`\`/`/`、长路径 `\\?\`、UNC、保留设备名（`CON`/`NUL`）。`assertWithin` 统一归一 + 拒绝绝对/盘符/UNC。
4. **`tcb login -k` 密钥进 argv**：进程表可读；脱敏日志 + `windowsHide` 只减不除（D14）。
5. **RPC Token 可被同源脚本读取**：仅防外部站点 CSRF，不防本机恶意扩展/脚本。
6. **白名单内 `node` 可执行任意 JS**：原语层面无法阻止，依赖模组可信 + 本机信任模型。
7. **`normalizeTrace` 依赖 hermes 工具名/字段形态**：工具名变化会降级到 `analyze` + `confidence:low`，不丢原文。
8. **能力层不自动长（D41）**：`game-modules` / `platform-modules` 必须走「候选 → 机审 → 入库」，**不做自动生长**。代价是能力扩展速度受审核链约束；收益是共享池永不被未审代码污染。**这条与 OpenGame 刻意相反**（它把 behaviors 写死在模板里，我们把能力做成需审核的独立包）。
9. **我们的模组比 OpenGame 的 hook 更灵活，因此风险更高**：OpenGame 把 AI 自由度压到 **9 个函数体 + config 数值**（`BaseGameScene` 2 必填 + 4 可选 hook、`BaseEntity` 3 可选 hook）；我们的模组是独立可装配包，**自由度大得多**。防护依赖三件事：① `ModuleManifest` 的 `extensionPoints`（能改哪）② 笼子七道 ③ 审核回流。**缺任一，灵活性即变成「AI 自由发挥」。**
8. **webpack/Vite 双构建链并存**：配置面变大，需 `prestart` 顺序保证（D15）。
9. **checkpoint 全量复制成本**：历史上限 + 排除 `node_modules/dist`（D19）。
10. **Playwright 浏览器/Windows 前置**：离线环境需预装；CI 文档写明。
11. **阶段划分非语义理解**：stage 是按字段/工具名的启发式映射，不等于模型真实意图，UI 应标"平台归一化"并可看原文。

---

## 10. 用户端质量保证 · Agent 抽象 · 交付形态（2026-12-08 用户拍板 D21–D29）

### 10.1 🔴 铁规（D28）：判定标准不得由 AI 生成

> **凡"判定标准"类——测试场景、验收断言、审核规则、门禁阈值、方案结构——必须来自平台预置或模板；AI 只能填参数，不能定义或修改标准。**

口诀：**AI 可以改数，不能自己改尺子**。落地：能写成脚本的判定，不许只写在提示词里（提示词靠模型自觉，脚本确定）。

### 10.2 回归场景三层（D29）：用户写不了

```
game-modules/<能力>/                    ← 平台作者写（跟模块版本走）
├── module.json
└── specs/acceptance.feature            ← 该能力的验收场景

用户项目 .gamemagic/specs/
├── inherited/                          ← 装了哪些模块就自动聚合（只读）
└── changes/<taskId>/                   ← 本次变更（模板生成，AI 只填值）
```

| 层 | 谁写 | 用户权限 | AI 权限 |
|---|---|---|---|
| 能力层 `acceptance.feature` | 平台作者 | 不可见 | 不可改 |
| 项目层 `inherited/` | 平台自动派生 | 只读 | 不可改 |
| 变更层 `changes/` | 固定模板 | 隐式 | **只能填"测什么"** |

变更层模板（任何新功能只能落进这三类，不许新增类别）：
```gherkin
Scenario: <新功能> 正常路径
Scenario: <新功能> 边界/非法输入
Scenario: 既有功能不受影响
```

回归闸跑 = `inherited/` 全量 + `changes/` 全量 → 加功能时老场景必被重跑，改坏立刻红。

**有效性四道保证**：① 能力层场景由模块作者写（非 AI 现编）② 随模块版本升级，`inherited/` 自动更新 ③ AI 受模板约束（只填值，不改结构/断言）④ **`spec-sanity-check.mjs` 机器校验**（Given-When-Then 齐全；断言指向可观测结果；禁 `expect(true)`、禁只测中间变量、禁 skip）

### 10.3 用户端四道闸（D26）：不可跳过

```
用户点「加功能」→ 平台强制：
 ① 流程闸  只能走平台定义步骤，无"跳过"选项
 ② 测试闸  平台先写场景 → 必须真红(RED) → 实现 → 必须真绿(GREEN)
 ③ 审核闸  独立审核 agent（实现者不自审）
 ④ 回归闸  inherited/ + changes/ 全量 + 视觉对比
 → 展示「改了 N 个文件 / 测试通过 / 点这里看效果」→ 用户「接受 / 放弃」
```

用户**没有**的选项：跳过测试、不写场景直接实现、改门禁/评分标准、让 AI 改机制（只能改值/换内容）。
失败 → **自动回退到上一快照**（用户零操作）。诚实边界：平台保证**下限**（不崩/不越界/测试过/不破既有）；**上限（好玩/手感）由用户点「运行」亲判**。

### 10.4 方案确认 = 选能力包（不写方案）

用户端**不存在"AI 现编方案"**：需求 → 能力匹配 → 参数确认 → AI 按该能力包实现规范接线。被拒给两条出路：① 换近似能力 ② 提能力提案（人审后进平台）。AI 自由度 = 能力映射 + 参数值。

### 10.5 Agent 抽象（D24）

```ts
interface AgentAdapter { run(task: AgentTask): AsyncIterable<AgentEvent> }
```
| Adapter | 场景 | 版本 |
|---|---|---|
| `HermesAdapter`（`hermes -z` + 读 `state.db.messages`） | 本地版默认 | **V0.2** |
| `DirectApiAdapter`（deepseek/openai + 平台自建 tool loop） | 云端版必需 / 只有 key 的用户 | V0.3 |
| `OpencodeAdapter` / `CodexAdapter`（可选） | 有对应 CLI 的用户 | V0.3+ |

不做无 AI 降级档（D25=B）。

### 10.6 daemon 双通道（D21）：HTTP + MCP

```
浏览器 ──HTTP──▶ daemon ──启动──▶ hermes
                    ▲                 │
                    └─────MCP────────┘  hermes 原生调 daemon 工具
```
已核实：`hermes --help` 有 `mcp` 子命令；本机 `config.yaml:118` 已有 `mcp_servers: http://127.0.0.1:8090/mcp` → hermes 是 MCP client 且支持 HTTP 形态。两通道共用同一套能力集与守卫（权限/审计集中）。

### 10.7 交付形态（D22=A / D23=C）

| 用户类型 | 交付 | 用户动作 |
|---|---|---|
| 有 Node 的开发者 | `npx gamemagic` | 一条命令 |
| 普通用户 | **绿色便携版（~90MB）**：`gamemagic.exe`(launcher) + `runtime/node.exe`(89MB 自带) + `app/daemon.js`(构建产物) | 双击 → 起服务 + 开浏览器 |
| 不想装任何东西 | **云端版** | 注册即用（付费） |

**体积真相（2026-12-08 实测，纠正此前 45–60MB 的错误估算）**：本机 `node.exe` = **89M**（Node v24.18.1），单个可执行文件的体积基本等于 Node 运行时本身；参考 `opencode.exe` = 202M。

**为什么用绿色便携版而不是 Node SEA**：SEA 打包的 exe **只能执行内嵌脚本，不能当通用 `node` 用**；而平台需要起子进程（`node server.js` 跑游戏服务器）。绿色便携版的 `runtime/node.exe` 可复用为通用解释器，且**不依赖用户系统 PATH 里的 Node**（与用户已装 Node 完全隔离，互不冲突）。
被否决方案：UPX 压缩（~35MB 但启动慢 + 杀软误报）；Go/Rust 重写 daemon（~15MB，工作量另计，记为 V1.0 优化项）；不打包要求用户装 Node（门槛回来）。

**不用 Electron**：它自带 Chromium（150–250MB），而本产品界面在**用户浏览器**里；类比 Jupyter/Ollama。只有需要独立窗口/托盘/自动更新时才加 Electron **壳**（壳只加载 `127.0.0.1:43100`，逻辑不进壳），V0.2 不做。
**诚实边界**：「零安装」与「用用户本地 hermes」技术上互斥——前者只能走云端版。

### 10.8 沉淀形态（D27）：跨 agent 可移植

| 沉淀 | 本质 | 跨 agent |
|---|---|---|
| `AGENTS.md`、`rules/*.md`、`*.feature` | 纯文档（hermes/opencode/codex 公共约定） | ✅ |
| `scripts/*.mjs`（门禁） | 纯脚本 | ✅ |
| `.hermes.md`、skill 自动触发、工具名（`patch` vs `apply_patch`） | **agent 私有** | ❌ 会走样 |

消除偏差三条：① 规则写「要达成什么」不写「调哪个工具」② **能写成脚本的判定就写成脚本** ③ 沉淀放项目内普通文件，不放 agent 私有目录。

### 10.9 agent 分发（D30=A：V0.2 就内置，首启按需下载）

```
gamemagic.exe（~90MB，含 runtime/node.exe，不含 agent）
  首次启动引导页：
    ① 探测本地已有 hermes：
       GM_HERMES_ENTRY → PATH → ~/AppData/Local/hermes → <GameMagic>/agent/
       ├ 有且版本 ≥ 最低版 → ✅ 直接用（继承其 HERMES_HOME，用户配好的 key 直接可用）
       └ 无 / 版本太老 → 显示「需要下载 agent（约 97MB）」[下载]
    ② 下载 → 解压 <GameMagic>/agent/，sha256 校验，断点续传，国内走 CDN
    ③ 已下载过 → 校验版本 + 完整性 → 跳过（不重复下载）
```

**三条防冲突硬规则**：
1. **探测优先，绝不覆盖用户已有的 hermes**（他可能已配好 key/记忆/技能）
2. **用内置 agent 时 `HERMES_HOME = <GameMagic>/.agent-home/`**（完全隔离，绝不写用户的 `~/AppData/Local/hermes`）
3. **版本门槛检查**：`hermes --version` 低于最低版 → 自动用内置版并提示（老版本没有 `-z`/`--in`/`--pass-session-id`，直接调不通）

**打包范围（实测）**：`hermes-agent` 整目录 3.1G，但**只有 `hermes_cli`+`agent`+`tools`+`gateway` ≈ 97M 是本体**；`node_modules`(1.2G)/`apps`(1.1G)/`tests`(100M)/`website`(30M) 不需打包。

### 10.10 模型策略（D33/D34）：机制兜底，不挑模型

> **平台不挑模型、不代管 key。** 用户在 hermes 里自己配 provider/model（他自己的 key）；平台只做机制兜底 + 一次冒烟检查。

**D33 机制约束优先**（把"模型能力风险"逐个转成机制，已做/待做）：
| 风险 | 机制解法 | 状态 |
|---|---|---|
| 改项目外文件 | `assertWithin` + apply 前路径校验 | ✅ 轮 1 |
| 跳步骤 | 状态机推进只有 `state.advance` 能做 | ✅ 轮 1 |
| 输出格式歪 | `PatchSchema` 校验 + 不符即拒 + 带示例重试 | 轮 3 |
| 改多/改少 | diff 必须命中声明的目标文件集合 | 轮 3 |
| 选错能力 | 能力匹配先走规则表，模型只在匹配不到时兜底 | 轮 3 |

**D34 冒烟验证（简化版）**：首启跑一次"最小改动"（把 index.html 的 `hello` 改成 `world`）；通过 → 记住该模型能跑通平台流程；失败 → 明确报错并给 hint（不静默）。

**明确不做（用户 2026-12-08 决定）**：不做本地模型（Ollama/llama.cpp）适配、不做免费模型专项适配、不做模型分级路由（L0/L1/L2 选不同模型）。
`context 裁剪`仍保留，但定位是**省 token 的常规优化**，不是为适配弱模型。

### 10.11 🔴 Agent 笼子（D38）：输入受限 + 输出必检

> 用户原话（2026-12-08）：「对于接入的本地弱模型，平台需要有机制来检测它的输出是否合理。就是说要把本地 agent 套在笼子里，让它始终不能跑出平台提供的这套成熟的机制和功能模块等能力，这样才能保证开发出来的游戏完全可控。」

**笼子分两半：进门限制（它能用什么）+ 出门校验（它产出的合不合法）。**

#### A. 进门限制（agent 的输入/权限被圈死）

| 限制 | 机制 |
|---|---|
| 只能改**声明过的文件** | 每次任务的 `AgentTask.scope` 列出允许改的文件集合；不在集合内的改动一律拒 |
| 不能改机制代码 | kernel / `gm-protocol` / 各模块的 `manifest` 一律**只读挂载**（不在 scope 内 + 二次校验） |
| 不能加依赖 | `package.json` 的 dependencies 段**锁定**，diff 触及即拒 |
| 不能自定标准 | 测试场景来自平台（D28/D29），agent 只填内容 |
| 不能跳步 | 状态机推进只有 daemon 的 `state.advance` 能做 |

#### B. 出门校验（七道检测流水线，全过才 apply）

```
agent 输出 → ① 结构 → ② 范围 → ③ 机制 → ④ 依赖 → ⑤ 类型 → ⑥ 运行 → ⑦ 测试 → apply
```

| # | 检测 | 判据 | 不过的处理 |
|---|---|---|---|
| ① **结构** | `PatchSchema` 校验（JSON 结构合法、字段齐全） | 拒 + **带正确示例重试**（最多 3 次） |
| ② **范围** | `diff.files ⊆ AgentTask.scope`（多改少改都算失败） | 拒 |
| ③ **机制** | diff 未触及 kernel/`gm-protocol`/`manifest`/`package.json.dependencies` | 拒 |
| ④ **依赖** | 无新增依赖 | 拒 |
| ⑤ **类型** | `tsc --noEmit` 通过 | 拒 |
| ⑥ **运行** | 起服务 + 页面加载无 console error + 目标元素存在 | 拒 |
| ⑦ **测试** | 平台场景（inherited + changes）全绿 | 拒 |

**关键设计**：①②③④ 是**纯机器判定**（不靠模型自觉）；⑥⑦ 是**真跑**（不靠断言猜）。①不过就重试，②–⑦ 任一不过 → **不进 apply，自动回退，报给用户"卡在哪一道"**。

#### C. 为什么这能让弱模型也能用

弱模型的失败模式（格式歪/幻觉路径/多改）全部落在 ①②③（纯机器可判）→ 直接拦住，**不会污染项目**。
它真正需要「理解」的只剩"在给定文件里按需求改内容" —— 这件事对 7B 级模型也可行。
**结论：笼子的强度决定能用的模型下限。**



## 11. 自检（④⑥⑨ 是否全落）

### 10.1 ④ 产出物
- [x] `solution.md`（本文件）
- [x] `specs/module-loading.feature`
- [x] `specs/rpc-primitives.feature`
- [x] `specs/ai-edit-flow.feature`
- [x] `specs/undo-redo.feature`
- [x] `specs/deploy-credentials.feature`
- [x] `specs/ui-states.feature`
- [x] 未生成 `specs/expected-state/`

### 10.2 ⑥ 九条验收
全部在 §7 表内逐条给出命令/断言与通过条件（1 源码 TS、2 产物被浏览器加载、3 daemon 无流程词、4 hermes 真跑、5 归一化展示、6 patch 根内+可见效果、7 undo/redo 往返、8 免登录部署、9 测试分层）。

### 10.3 ⑨ 十二问
| 问题 | 落点 |
|---|---|
| Q1 RPC 契约 | §3 Q1 + §4.1 |
| Q2 前端模组加载 | §3 Q2 + §4.3 |
| Q3 `gm-protocol` 内容 | §3 Q3 + §4.2 |
| Q4 hermes 链路 | §3 Q4 |
| Q5 思考归一化 | §3 Q5 |
| Q6 patch | §3 Q6 |
| Q7 redo 模型 | §3 Q7 |
| Q8 部署凭据 | §3 Q8 |
| Q9 构建链 | §3 Q9 |
| Q10 测试分层 | §3 Q10 |
| Q11 安全边界 | §3 Q11 + §9 |
| Q12 迁移策略 | §3 Q12 + §5 |

### 10.4 其他约束
- [x] 锁定决策 D1–D6 + hermes A 方案未重开（§1/§2/§3 均按其执行）。
- [x] 未写任何业务代码（只写 `solution.md` 与 6 个 `.feature`）。
- [x] 未做 git 写操作。
- [x] 未改 GTS-Play 仓。
- [x] 引用既有事实标注「见继承上下文 #N」；本方案新增读取的现状文件按 `file:line` 引用（如 `core.ts:198-216`、`server.ts:78-98`、`state.ts:33-46`、`checkpoints.ts:16-26`）。
- [x] 调查 ≤3 轮（目标目录、根 `package.json`、daemon/kernel/module 现状各 1 轮），未超出预算。

---

## 12. OpenGame 对标结论与取舍（2026-12-09）

> 资料：论文《OpenGame: Open Agentic Coding for Games》arXiv 2604.18394v2（454 行全文，含附录 A/B 全部 prompt 规范）+ 学术版仓 `github.com/leigest519/OpenGame`（`agent-test/` 下真代码）。
> 详细拆解与原文级细节见：`笔记/代码笔记/2026-12-09-OpenGame实现机制与参考价值.md`（929 行）。

### 12.1 它的核心机制（三件）

| 机制 | 是什么 | 关键数据 |
|---|---|---|
| **Game Skill = Template Skill + Debug Skill** | 骨架自动长 + 调试知识自动长 | 消融：hook-driven 值 **−10.1 BH / −11.6 IA**；三层阅读 −8.6 IA；自训模型只 **+1.1 BH** |
| **Template Method（hook 覆写）** | 固定骨架 `create()/update()`，只允许覆写 9 个 hook + 填 config | **这就是「改值可、改机制不行」的代码级实现** |
| **Debug Skill 的 Generalizer** | 同 error code 攒够阈值 → 自动升级为**可执行 ValidationCheck** | 实测：条目 14→23、规则 2 条、已预防 3 次 |

### 12.2 三层错位（**必须先分清，否则会抄错**）

| 层 | 它的对应物 | 我们的对应物 | 能否自动长 |
|---|---|---|---|
| **骨架层**（怎么组织项目）| meta-template M0 → template family | 游戏脚手架 `templates/game-scaffold` | ✅ 能（D39）|
| **能力层**（能做什么）| `behaviors/` + 9 大招（**模板内文件**）| **功能模组** `game-modules`（**独立可装配包**）| ❌ **不能**（D41）|
| **内容层**（这次做什么）| `gameConfig.json` 数值 + hook 实现 | 参数 + 内容 | — |

> 🔴 **它的 Template Skill 自动长的是「骨架族」，不是「能力模组」。** 把"自动长"直接套到 `game-modules` 上会出事。

### 12.3 自动生成：分三类，结论不同

| 类型 | 能否自动长 | 理由 | 决策 |
|---|---|---|---|
| 骨架族 | ✅ 能 | 结构是"形状"，不涉及能力语义 | **D39**（V0.3）|
| 调试规则 | ✅ 能且正缺 | 规则可验证（门禁/测试能证伪），风险低 | **D40**（V0.2 收口后立即）|
| 能力模组 | ❌ 不能 | 自动长 = 未审代码进共享池，违反"不污染共享" | **D41**（否决）|

### 12.4 我们学它什么（三条，都有决策号）

1. **hook 覆写的具体形态** → `ModuleManifest.extensionPoints`（D42）：明确枚举「允许你动的 N 个点」
2. **正面清单比禁令有效** → `capability-rules.json` 改「需求关键词 → 现成能力 + 参数」形态（D43）
3. **失败→规则自动升级** → Debug Skill 的 Generalizer（D40）

另有（V0.3 起）：
- 执行前校验（Proactive）→ **D44**
- `template_api.md` 的 KEEP/UPDATE/COPY/REFERENCE 四标注
- GDD 六节 = 六个执行契约（每节对应一个下游消费者）
- 三层阅读策略（API 摘要 → 目标文件 → 指南最后）
- 行为验证：50-tick 烟测 + 3 档模拟（reference 应赢 / weak 挣扎 / idle 输）

### 12.5 我们不学它什么（三条）

| 不学 | 理由 |
|---|---|
| **能力层自动长** | 违反"不能污染共享"的红线（D41 否决）|
| **自训专用模型** | 消融显示只 +1.1 BH，而框架本身（hook-driven）值 +10.1；不值（评论区「低熵工程」12 赞也质疑这点）|
| **把能力写死在模板里** | 我们是独立可装配模组 + 跨项目共享，写死就失去模组的组合与回流能力 |

### 12.6 设计思想差异（一句话）

> **它靠「收窄自由度」防跑偏**（9 个函数体 + config，想跑偏没空间）；
> **我们靠「契约 + 笼子 + 审核」防跑偏**（更灵活，但必须有兜底）。
> **我们的风险在：模组没有 manifest 契约，灵活性直接变成自由发挥。** 这正是 D42/D43 要补的。

### 12.7 待办落点清单

| # | 事项 | 决策号 | 排期 |
|---|---|---|---|
| 1 | `ModuleManifest` 补 `extensionPoints` + `doesNotAssume` schema | D42 | V0.2 补字段（不强制）|
| 2 | `capability-rules.json` 改正面清单形态 | D43 | V0.2 补 |
| 3 | Debug 规则库 + Generalizer | D40 | V0.2 收口后立即 |
| 4 | 骨架族自动长 | D39 | V0.3 |
| 5 | 执行前校验（Proactive） | D44 | V0.3 |
| 6 | 行为验证（50-tick + 3 档模拟） | — | V0.3（需先定"能赢"的机器判据）|

### 12.8 失败知识库的权限与状态机（D40 的硬约束）

> **核心原则：agent 只「报」，平台定「收不收、怎么修、能不能升级」。**
> 动机（用户原话）：*「如何保证 agent 自动长出来的修法不跑偏不出意外？这些失败的处理方式是不是也要由平台定出一套处理规则？」*

**OpenGame 的风险点**：`Diagnoser`（诊断）与 `Repairer`（修复）**都是 LLM 在做**，修完**直接写库** —— 「谁犯错、谁下结论、谁写知识」全在 agent 手里。一旦归纳错，错误知识会传染所有后续项目。

**我们的六环节分工（平台定死）**：

| # | 环节 | 谁做 | 硬约束 |
|---|---|---|---|
| ① | 发现失败 | agent | 只能提交**结构化失败报告**（签名 + 上下文 + 自己的猜测）；**禁止 agent 直接写库** |
| ② | 根因判定 | **平台机制** | 根因必须**可机器验证**（编译/测试/静态检查能证伪）；**不接受 agent 自述** |
| ③ | 修法执行 | **平台固定流程** | 修法**不是** agent 自己改，而是**在笼子里改 → 七道全过 → 才允许 apply** |
| ④ | 能否入库 | **平台判定** | 三条同时成立才写库：修复后该测试变绿 / 全量无回退 / diff 命中声明目标。任一不满足 → 丢弃 |
| ⑤ | 能否升级门禁 | **人审** | 升级 = 改的是**平台校验面**（影响所有后续项目）→ **必须人拍板**，不许自动升 |
| ⑥ | 坏条目处置 | 平台 | 每条带 `来源/验证次数/生效版本/影响范围`；**可一键禁用 + 回滚**，禁用后不影响已通过项目 |

**条目状态机（agent 不能改状态）**：
```
observed ──(测试变绿 + 无回退 + diff命中)──▶ verified ──(人审)──▶ rule
   ↑                                            │
   └────────(验证失败 / 复用后又红)──────────────┘  → 丢弃或降级 disabled
```

**三条铁律**：
1. **只有 `verified` 条目能被复用**；未验证条目只能作为"线索"给人看，**绝不喂给 agent 当修法**
2. **修法永远在笼子里执行**（走 `work.apply`，必须 `E_CAGE_REQUIRED`），**禁止直改真项目旁路**
3. **升门禁必须人审 + 可回滚**（有禁用开关 + 有"禁用后行为不变"的测试）

**防"错误知识被反复复用"（比防首次归纳错更重要）**：
```
同一条目被复用 ≥2 次后仍然失败
  → 自动标记 suspect，停止复用
  → 转人工复核；复核不通过 → 永久 disabled + 记入 rejected.json（反例库）
```

**落盘形态与权限**：
```
GameMagic/.debug-protocol/
├── entries.json     # state: observed | verified | suspect | disabled
├── rules.json       # 已升门禁的规则（每条带 enabled 开关 + 审批记录）
├── rejected.json    # 反例库（验证失败/被禁用条目，永久留档防再犯）
└── README.md        # 平台规则本体（人读；agent 只读）
```
| 谁 | 读 | 写 |
|---|---|---|
| agent | `entries.json`（只 verified）+ `rules.json`（只 enabled）| **只能写** `.tmp/failure-reports/*.json`（提交候选）|
| 平台进程 | 全部 | `entries.json` 状态迁移 |
| 人 | 全部 | `rules.json` 的 `enabled` / 新增规则 |

**自动/不自动的边界（一句话）**：
> 自动**收集**证据 ✅ · 自动**复用**已验证修法 ✅（复用时再过门禁）· 自动**判定**根因 ❌ · 自动**升级**门禁 ❌ · 自动**改代码** ❌（必须过笼子七道）
>
> 最坏情况：一条候选条目错了 → 被 suspect 拦下 → **进不了共享池**，不会传染。

---

## 13. V0.2b 收口范围（2026-12-09 用户拍板）

> **为什么是 V0.2b 不是 V0.3**：V0.2 主链路已跑通，但**「AI 不跑偏」这条产品语义没成立**（实测一句「把背景改成深空星空」被通用 agent 重写成整个游戏）。V0.2b 的任务是**把「不可控」修成「可控」**，属补正不属于新能力。V0.3 留给自动进化/能力回流/多平台。

### 13.1 SPA 只提供六个流程（范围钉死）

| # | 流程 | 行为 | 状态 |
|---|---|---|---|
| 1 | **撤销 / 重做** | checkpoint cursor（已有）| 保留 |
| 2 | **新建项目** | 输入**项目名 + 项目描述** → 建空项目（脚手架）→ `index.html` **显示项目名和项目描述** | 需改（现在只有"需求"单字段）|
| 3 | **功能流程** | 见 §13.2：**只允许两种能力** | **重做** |
| 4 | **运行** | 起 `node dist/server.js`，端口 43200+ | 保留 |
| 5 | **部署** | tcb hosting deploy（已修 `.js` 扩展名误拒 bug）| 保留 |
| 6 | **流程细节展示** | 见 §13.4：加工后展示，**不暴露 agent 原始思考** | 新增 |

**明确不做（V0.2b 范围外）**：模组商店、多游戏类型、资产导入、多人联机、能力回流。

### 13.2 功能流程：只允许两种能力（**这是 D33「自由度压最小」的真正落地**）

| ID | 能力 | 输入 | 产出 patch（严格限定） |
|---|---|---|---|
| **a** | **在 `index.html` 中增加一段描述文字** | `{ text: string }` | 在 `<main>` 内追加 `<div class="gm-desc" data-gm-ai="added">TEXT</div>` |
| **b** | **删除 `index.html` 中增加的描述文字** | `{}` | 移除所有 `[data-gm-ai="added"]` 节点 |

**硬约束**：
- 目标文件**只能是 `index.html`**（笼子第②道会验）
- 改动范围**只能是 `main` 内那个 div**（`mustTouch` + diff 目标集合校验）
- **不允许**改样式、改结构、改脚本、新增文件
- **不允许**理解句子语义做扩张（"再好看点" → 明确拒绝：`E_CAPABILITY_UNMATCHED`）

**能力匹配（capability-rules.json）形态**（学 OpenGame `template_api.md` 的正面清单）：

```jsonc
{
  "capabilities": [
    {
      "id": "add-index-text",
      "keywords": ["增加", "添加", "加入", "写上", "加一段", "加句", "描述文字", "文字"],
      "params": { "text": { "type": "string", "required": true, "maxLength": 200 } },
      "target": { "file": "index.html", "selector": "main", "op": "append" },
      "patchTemplate": "<div class=\"gm-desc\" data-gm-ai=\"added\">{text}</div>"
    },
    {
      "id": "remove-index-text",
      "keywords": ["删除", "删掉", "移除", "去掉", "删"],
      "params": {},
      "target": { "file": "index.html", "selector": "[data-gm-ai=\"added\"]", "op": "remove" }
    }
  ],
  "unmatchedHint": "当前只支持：①在页面增加一段描述文字 ②删除增加的文字"
}
```

**匹配不上 → 明确拒绝并给出可做的事项**（这正是 OpenGame §10「反自创清单」的正面清单思路）。

### 13.3 「加入功能」流程 = feat skill 的简化版（2026-12-09 重写）

> 兄弟原话：「应该都在加入功能的流程中自动做这些啊！！！这个流程其实就是我们 feat skill 流程的简化版本啊（如移除了方案确认，因为使用的是平台提供的功能模块，方案已经确认）」

#### 13.3.1 用户视角：只有一个动作

```
用户在功能框写一句需求 → 点「执行」
```

**之后的 10 个步骤全部在流程内自动执行，用户不需要知道、也不需要干预。**
不存在「先应用，再额外验证」这种附加动作 —— **「加入功能」就是这一整条链。**

#### 13.3.2 流程内部的 10 个步骤（自动执行）

> 🔴🔴 **2026-12-09 两次补正**：
> ① 第一版只有 7 步，**漏了整个审核阶段**；
> ② 第二版把 feat skill 的 Phase C **直接搬过来**，也是错的 —— 见下面「为什么不能照搬」。
>
> 兄弟原话：「这个审核阶段应该**不能直接搬过来**！因为要考虑到增加的是平台提供的**已经验证的功能模块**，
> 因此整体比较成熟；且**对象是用户开发的游戏**，而不是平台提供的功能模块！」

| # | 步骤 | 做什么 | 手段 | 何时执行 | 失败时给用户看到什么 |
|---|---|---|---|---|---|
| **1** | 能力匹配 | 需求 → 能力 ID + 参数 | 纯函数 `matchCapability` | 总是 | 「这个需求还做不到」+ 可做清单（可点击引导） |
| **2** | 生成改动 | 按 `patchTemplate` 生成确定性 patch | 模板生成 | 总是 | （内部错误，转人话） |
| **3** | 静态检查 | 结构 / 范围 / 机制 / 依赖 / 类型 | 规则表 | 总是 | 「改动不合规」+ 哪一条不过 |
| **4** | 起预览 | 起服务加载页面 | 真服务 | 总是 | 「页面未能加载」 |
| **5** | 产物断言（默认 BDD） | 断言**渲染后页面**的 DOM | BDD | 总是 | **「改动写入了，但页面上没生效」** |
| **6** | 自动 E2E | 真浏览器交互后断言 | E2E | 仅 `verify.method="e2e"` | 「交互没有响应」 |
| **7** | **适配审（轻量）** | 见 §13.3.2b：参数映射 / 上下文适用 / 影响面 | **自动核对为主**（异常才转人审） | **默认做** | 「这个改动在你这个游戏里不适用：<具体原因>」 |
| **8** | 按适配审意见处理 | 参数纠正 / 拒绝 / 提示用户改需求 | 执行者 | 有意见时 | （内部） |
| **9** | 复审 + 回归 | 重跑第 5 步（及按需第 6 步） | 重跑断言 | **第 8 步发生过就必须跑** | 「修正引入了新问题」 |
| **10** | 按需截图分析 | 截图 + 多模态判断外观 | 视觉模型 | 仅 `verify.method="screenshot"` | 「外观不符合预期」 |

**收尾**：全部通过 → 记录 checkpoint（可撤销）+ 告诉用户「已在页面上生效」；任一步失败 → 明确说哪一步没过，不标记完成。

#### 13.3.2b 为什么不能照搬 feat skill 的 Phase C

| 维度 | GTS-Play 的 feat（Phase C 那套） | 平台的「加入功能」 |
|---|---|---|
| **代码谁写的** | **AI 现写**（可能错） | **平台预置模块**（已验证过） |
| **要审实现吗** | ✅ 必须逐行读 diff | ❌ **审模板 = 重复平台自己的验证**，纯浪费 |
| **有调用链吗** | ✅ 有（要追） | ❌ **没有**（本质是一次模板替换，插一个 `<div>`） |
| **主要风险** | 实现错误 / 同类残留 / 偷偷放宽判据 | **参数错 / 上下文不适用 / 影响目标之外的东西** |
| **审的对象** | 平台代码 | **用户这个游戏里的这次改动** |

**所以照搬 C1 首审 + 追调用链是荒唐的**：这里根本没有调用链，代码也不是新写的。

##### 适配审只审三件事（第 7 步的实质）

| # | 审什么 | 判据 | 典型失败 |
|---|---|---|---|
| **a** | **参数映射** | 用户原始输入 → 能力参数是否正确（长度截断 / 转义 / 空值 / 类型） | 用户输入带引号，模板替换后 HTML 结构被破坏 |
| **b** | **上下文适用** | 该能力的 `target` 在**这个具体游戏**里**存在且唯一** | 用户先前把 `<main>` 删了 → `add-index-text` 无处可加 |
| **c** | **影响面** | 对比改动**前后**的渲染快照，确认**目标之外没有变化** | 插入的 div 撑破布局 / 覆盖了别的元素 |

**（c）是产物断言覆盖不到的那部分** —— 第 5 步只证明"目标效果发生了"，不证明"没碰别的东西"。

##### 保留深度审（C1 那套）的两个触发条件

| 触发 | 走什么流程 |
|---|---|
| **平台模块本身在变**（维护者改 `capability-rules.json` / `patchTemplate` / 模板） | 这是**平台的 feat**，走**完整 Phase C**（C1 首审 → 修 → C1-r2 复审 → 回归） |
| 产物断言通过但**用户反馈不对** | 转人工 / 深度排查 |

##### 一条通用原则（本轮第 3 次同类错误的总结）

> **把外部流程/框架搬到本平台前，必须先列出「对象差异表」**：
> 谁写代码 / 审的对象是什么 / 有没有调用链 / 主要风险是什么。
> **差异表没写出来之前，不允许直接搬。**

本轮的实证：E2E 框架直接复制（→ 分叉）、OpenGame 自动长能力直接对标（→ D39 撤回）、
feat skill 的 Phase C 直接搬（→ 审错对象）。**三次全是同一个错。**

#### 13.3.3 三种测试手段的边界（默认只用 BDD）

> 兄弟原话：「应该包括 bdd、自动 e2e、截图分析三种测试手段，但**一般只用 bdd 即可**」

| 手段 | 测什么 | 断言形态 | 何时用 | 成本 |
|---|---|---|---|---|
| **BDD（默认）** | **渲染后的 DOM 状态** | 节点数 / **是否可见** / 文本等于 | 能写成断言的都走这个 | 低（起预览 + DOM 断言） |
| **自动 E2E** | **交互行为** | 操作之后的状态 | "点了才出现/按了才动"的现象 | 中（真浏览器真操作） |
| **截图分析** | **视觉外观** | 多模态判断 | **DOM 断言不了的视觉需求**（如"背景是深空星空"） | 高（多模态模型） |

**升级顺序**：BDD 优先；断言写不出来才升 E2E；连 E2E 也测不了视觉才用截图分析。

#### 13.3.4 验证规格由「能力清单」声明（不靠 AI 自由判断）

每条能力**自带**它该怎么被验证 —— 这是「能力清单」这个设计带来的直接好处：

```jsonc
{
  "id": "add-index-text",
  "target": { "file": "index.html", "selector": "main", "op": "append" },
  "patchTemplate": "<div class=\"gm-desc\" data-gm-ai=\"added\">{text}</div>",

  "verify": {                                    // ★ 产物验证规格
    "method": "bdd",                             // bdd（默认）| e2e | screenshot
    "assert": [
      { "kind": "count",   "selector": "[data-gm-ai=\"added\"]", "expect": ">=1" },
      { "kind": "visible", "selector": "[data-gm-ai=\"added\"]" },
      { "kind": "text",    "selector": "[data-gm-ai=\"added\"]", "from": "params.text" }
    ]
  }
}
```

```jsonc
{
  "id": "remove-index-text",
  "verify": {
    "method": "bdd",
    "assert": [ { "kind": "count", "selector": "[data-gm-ai=\"added\"]", "expect": "==0" } ]
  }
}
```

**为什么必须「可见」而不是「存在」**：
静态检查只能看到文件里有那个 `div`。如果模板 CSS 写了 `.gm-desc { display:none }`，或父容器 `height:0; overflow:hidden`，**文件对、用户看不见、我们全绿**。
所以断言必须落在**渲染后页面**上（`offsetParent !== null` 且 `getBoundingClientRect().height > 0` 且 `opacity > 0`）。

#### 13.3.5 与完整 feat skill 的差异（简化了什么、为什么）

| feat skill 步骤 | 本流程 | 为什么 |
|---|---|---|
| 写方案 / **方案确认** | ❌ **移除** | 用的是**平台预置功能模块**，方案本身就是平台给的，**已经确认过** |
| 实现 | ✅ 保留（第 2 步） | 按模板生成，不需要 LLM 自由写代码 |
| 静态检查 | ✅ 保留（第 3 步） | 结构/范围/机制/依赖/类型，规则表自动查 |
| **代码审核（Phase C）** | ✅ **保留（第 7-9 步）** | **C1 首审 → 按意见修 → C1-r2 复审 → 审核后回归**；审核者必须独立实例 |
| **BDD 测试** | ✅ 保留（第 5 步，默认） | **对用户产物断言**，不是对平台代码 |
| 自动 E2E | ✅ 保留但**按需**（第 6 步） | 只有需要交互的能力才跑；全量跑太慢 |
| 截图分析 | ✅ 保留但**按需**（第 7 步） | 只有视觉类能力才跑 |
| 提交 / 推送 git | ❌ 移除 | 平台自己管 |
| 通知 / 汇报 | ✅ 保留（收尾） | 用户看到人话结果 |

### 13.4 流程细节展示（加工后给用户看）

**原则**：用户看到的是**产品语言**，不是 agent 语言。

| 内部事件 | 显示给用户 |
|---|---|
| `work.create` 成功 | 「正在创建安全副本…」 |
| `hermes.run` 启动 | 「AI 正在按模板修改页面…」 |
| 笼子第 2 道通过 | 「检查 1/7：改动范围正确 ✓」 |
| 笼子第 6 道通过 | 「检查 6/7：页面可正常加载 ✓」 |
| `work.apply` 成功 | 「已应用到项目」 |
| `ai.run.failed` + classification | 「未能完成：<用户可读原因>」 |

**禁止展示**：
- agent 的 reasoning / thinking 原文
- agent 的工具调用原文（`file_write(...)` 这类）
- 内部错误码（`E_CAGE_REQUIRED`）→ 必须转成中文可读
- token/路径等技术细节

**展示位置**：SPA 的「流程进度」面板（复用现有 `trace.stages`，但映射成本地表）。

### 13.5 测试改造（技术债清理，同步做）

| # | 现状 | 目标 |
|---|---|---|
| 1 | **20 个 `.test.ts`**，其中 8 个与 `.steps.ts` 重复 | **清零**：独有断言并入 `.steps.ts`，然后删除 `.test.ts` |
| 2 | **12 个功能无 BDD** | 每个补 `.feature` + `.steps.ts` |
| 3 | **E2E 用 Playwright 原生**，与 GTS-Play 不是同一套 | **迁移到 GTS-Play 框架**：`e2e-runner.cjs` + `run-regression.cjs` + `blocks/*.cjs` + `scenarios/*.json` |
| 4 | **无 BDD 集成场景** | 新增 `flow-integration.feature`：一条场景走完「新建项目 → 加文字 → 删文字 → 运行」真实链路 |
| 5 | 无耗时/失败残留断言 | 补 `health < 1s`、`失败后副本被清理`、`node 能跑 tcb`、`health 与 hermes.run available 一致` |

### 13.6 验收判据（V0.2b 缺一不合格）

1. **SPA 只有 6 个流程**（截图 + 代码 grep 证明无多余入口）
2. **能力匹配**：`add-index-text` / `remove-index-text` 两条各跑通一次（真机）
3. **不匹配的 prompt 被拒**：输入「把背景改成深空星空」→ 返回 `E_CAPABILITY_UNMATCHED` + 提示可做的事项（**不得**再让 hermes 自由发挥）
4. **hermes 不再被喂原始 prompt**：`flow-ai-edit` 里 grep 不到 `runLegacyFreeform` 被调用
5. **展示加工**：UI 面板无 agent 思考原文 / 无内部错误码
6. **测试**：`.test.ts` = 0；每个功能有 `.feature`；`spec-sanity` PASS；全量绿
7. **E2E 同框架**：`node packages/frontend-multiplayer/test/e2e/run-regression.cjs` 风格的 runner 能跑通 GameMagic 场景
8. **集成 BDD**：`flow-integration.feature` 一条场景端到端绿

### 13.7 与既有决策的关系

| 决策 | V0.2b 影响 |
|---|---|
| **D33 自由度压最小** | ✅ **本版才真正落地**（a/b 钉死 + 模板生成）|
| **D28 判定标准来自平台** | ✅ 能力表、patch 模板、验收判据都由平台预置 |
| **D38 笼子七道** | ✅ 保留，且新增 `mustTouch` 目标集合校验 |
| **D42 `extensionPoints`** | V0.2b 用 `capability-rules.json` 的 `target` 字段表达「允许动哪」 |
| **D43 正面清单** | ✅ **本版落地**（`capability-rules.json` 就是正面清单）|
| **D40 失败知识库** | 不阻塞；V0.2b 后做 |

### 13.8 Pillowfort 对标结论 + 本轮新增四项（2026-12-09 二次拍板）

> 学习材料：《Pillowfort机制拆解与对GameMagic的启示》（`笔记/代码笔记/2026-12-09-Pillowfort机制拆解与对GameMagic的启示.md`）
> 拍板：**A3 / A4 / A5 / A6 进 V0.2b，其余（A1/A2/A7/A8）暂不做**；源码包发布位置先不管。

#### 13.8.1 🔴 关键纠正：Pillowfort 不是「无限自由」

**初次判断「它自由度宽、我们窄」是错的**（兄弟纠正：「他也不是任何自由度的！它的自由度跟我们差不多，也要在平台的模板、能力范围内」）。

原文铁证：

| 它做不了 | 原文 |
|---|---|
| 系统级功能 | 「**存档/读档、成就体系、商店经济、复杂的技能树、网络同步逻辑**这类需要深度架构设计的功能，**很难通过"圈画+一句话指令"的方式可靠地构建出来**」 |
| 生产就绪 | 「官方明确指出，**不要把"能在浏览器里玩"等同于完成了性能优化、存档系统、账号体系、多人联机或商用发布验证**」 |
| 复杂逻辑 | 「AI 生成的代码库在复杂逻辑面前，**稳定性和可维护性都未经检验**」 |
| 重写 | 「修改是"**调整**"，不是"重写"…… 在 AI 生成的**现有工程框架内做增量式的调整**」 |

**正确的对照**：

| 维度 | Pillowfort | GameMagic（V0.2b） |
|---|---|---|
| **约束来源** | 平台**模板**（引擎骨架 + 模板类 + 扩展点） | 平台**能力清单**（`capability-rules.json`） |
| **操作形态** | 模板扩展点内**增量调整** | 能力清单内**结构化 patch** |
| **能力粒度** | 较细（几何/颜色/实体/音效） | 较粗（加文字/删文字） |
| **边界表达** | **隐式**（靠模板兜底） | **显式**（`E_CAPABILITY_UNMATCHED`） |
| **防跑偏** | 模板 + 官方「一次只改一两处」建议 | 能力表 + 笼子七道 + 提案确认 |
| **产出定性** | **原型**（明说「别当代码库，去 Unity 重做」） | **可用游戏**（真链路上线） |

> **结论**：连 Google 的产品都没让 AI 自由发挥 —— **「能力清单 + 模板」是正解，不是过度限制**。
> 真实差距只有两条：**①能力清单的丰富度 ②表达效率（视觉锚定 vs 文字描述）**。
> 我们不学它的表达方式（视觉批注），守住我们的方式（能力表），但要把**能力清单逐步做厚**（V0.3 起）。

#### 13.8.2 A3 修改不阻塞（进 V0.2b）

| 项 | 内容 |
|---|---|
| **学什么** | 它提交修改后不干等：后台生成的同时，**当前版本仍可试玩** |
| **我们现状** | 同步阻塞：跑完才给 diff，预览面板不可用 |
| **落地要求** | ①提交改动期间，**预览面板保持可操作**（不断线、不白屏、不 disable）<br>②改动在**副本**里并行准备（现有 `work.create` 机制已支持）<br>③完成后出 **「新版本已就绪，要切换吗」** 提示<br>④**禁止自动切换**（必须用户显式确认 —— 守住"可控"）<br>⑤若失败，预览仍停在旧版本 + 明确失败原因 |
| **验收** | ①提交期间 `preview` 元素仍在且可交互 ②完成后出现切换按钮 ③点切换后页面内容变化 ④点"不切换"内容不变 |

#### 13.8.3 A4 Play/Edit 一处入口（进 V0.2b）

> ⏸ **框选（原 A4-2）已推迟**：兄弟 2026-12-09 三次拍板「框选和二次开发目前都不做，以后再说」。
> 设计已留档于 §13.8.9，不进 V0.2b。

| 项 | 内容 |
|---|---|
| **学什么** | 同一个画布，Play/Edit 切模式（原版还有圈选/画草图，我们**暂不学**） |
| **我们现状** | 「运行预览」与「功能流程」是两个独立面板，用户要在脑子里关联 |
| **落地要求** | ①预览面板加按钮 **「在这里改」**<br>②点击后滚动/聚焦到「功能流程」区域<br>③把**上下文**传进去并显示：读当前项目 `index.html`，数 `[data-gm-ai="added"]` 的个数<br>　- 0 个 → 「当前页面还没有增加的说明文字」<br>　- ≥1 个 → 「当前页面已有 N 段说明文字（可继续增加，或删除已增加的）」<br>④输入框 placeholder 随上下文变化 |

**验收**：
1. 运行后预览有「在这里改」按钮
2. 点击后功能流程显示上下文文案
3. **无文字时**显示「还没有增加的说明文字」；**有 1 段后**显示「已有 1 段说明文字」
4. 页面上**不存在**任何圈选/画草图/批注 UI（`grep -rn "canvas\|drawRect\|annotat\|圈选\|批注" packages/gm-ui/src/` → 0 命中）

#### 13.8.4 A5 引导式拒绝（进 V0.2b）

| 项 | 内容 |
|---|---|
| **学什么** | 它用「引导式创作」把模糊念头拆成可操作要素；我们目前只干巴巴拒绝 |
| **我们现状** | `E_CAPABILITY_UNMATCHED` + 纯文本能力列表（`当前只支持：①…②…`） |
| **落地要求** | 匹配失败时给**可点击**的引导项：<br>①「**增加一段说明文字**」→ 点击后聚焦 text 输入并预填模板<br>②「**删除已增加的文字**」→ 点击直接生成提案（无需输入）<br>③保留兜底文案「你还想做什么？当前支持以上两项」<br>④**点击引导项 ≠ 直接执行**，仍要走「提案 → 确认」 |
| **验收** | 输入「把背景改成深空星空」→ 出现 **2 个可点击项**（不是纯文本）→ 点「增加一段说明文字」后 text 输入框获得焦点 → 仍显示提案待确认 |

#### 13.8.5 A6 对外表述：产出直接可用（进 V0.2b）

| 项 | 内容 |
|---|---|
| **学什么** | 它反复强调「别把 AI 输出当代码库，最后去 Unity/Godot 重做」—— **对边界的坦诚** |
| **我们** | 我们**已经**是「能力边界内产出可用游戏」，这是**差异点** |
| **落地要求** | 不改代码逻辑，只改文案：<br>①新建项目页副标题：**「产出直接可用的游戏，不是需要重写的原型」**<br>②About/设置页对照说明：**「与"AI 生成草图"类工具不同，本平台的每次改动都在能力清单内，产物可直接运行与部署」**<br>③**不夸大**：不说"任何游戏都能做"（那是我们反对的表述） |
| **验收** | ①`grep` 到上述两句文案 ②页面可见 ③**全站 grep 不到**「任何游戏」「无限自由」「任意品类」这类夸大表述 |

#### 13.8.6 暂不做（留档）

| ID | 项 | 原因 |
|---|---|---|
| A1 | 导出/导入 + 二次开发 | 兄弟：「源码包位置先不管」；牵涉云端发布-拉取-血缘，V0.3 |
| A2 | 从现有作品起步 | 与 A1 同族（项目复制/分发），一起做 |
| A7 | 素材上传 | V0.2b 能力太窄（只有加/删文字），上传了用不上 |
| A8 | 异步协作 | 本地单人定位；多人 V0.4+ |

#### 13.8.6b 二次开发的形态约束（⏸ **暂缓 · 以后再说**）

> **状态**：兄弟 2026-12-09 三次拍板「框选和二次开发目前都不做，以后再说」。
> 本节仅留档设计结论（已经想清楚了，动手前不用重想），**不进任何版本计划**。

> 兄弟原话：「**只有云端版才能让其他人二次开发**（其他人用本地版或者云端版均可）（因为代码在云端，可直接下载到本地）」

##### 🔴 核心约束：二次开发的**门槛是「原作已部署到云端」**

| 原作者 | 原作状态 | 他人能否二次开发 | 二次开发者的形态 |
|---|---|---|---|
| 甲 | **本地项目，未部署** | ❌ **不能** | —（代码只在甲的机器上，别人拿不到） |
| 乙 | 本地项目，**已部署到云端** | ✅ **能** | ①**本地版**：下载源码到本地 ②**云端版**：在线建副本 |
| 丙 | 云端创建的项目 | ✅ **能** | 同上 |

**为什么必须这样**：
> 本地版项目的**唯一副本在作者机器上**。平台没有权限、也不应该去访问用户的本地磁盘 —— 那等于把"本地/隐私"这个卖点毁掉。
> 所以：**部署 = 把源码也送上云端 = 授权他人二次开发**。

##### 部署时到底上传什么（关键设计）

现在部署只上传**静态产物**（`dist/`）。要支持二次开发，部署必须**同时上传源码**：

```
部署（tcb hosting deploy）
  ├─ dist/          静态产物（在线玩，已有）
  └─ sources/       ★新增：可二次开发的源码包
       ├─ index.html
       ├─ module.json
       ├─ package.json
       └─ .gamemagic/manifest.json   （项目元数据：能力版本、模板版本、checkpoint 指针）
```

**`.gamemagic/manifest.json` 要记什么**（决定别人下了能不能接着改）：

| 字段 | 用途 |
|---|---|
| `templateVersion` | 原作基于哪个模板版本（版本不符 → 拒绝导入，防"改出来跑不起来"）|
| `capabilitySetVersion` | 原作支持哪些能力（别人本地平台版本低 → 明确告知缺哪些能力）|
| `sourceProjectId` / `author` | 血缘（**可选**：兄弟未定是否保留）|
| `publishedAt` | 发布时间 |

##### 二次开发者的两种形态

| 形态 | 路径 | 优劣 |
|---|---|---|
| **本地版** | 打开原作链接 → 点「下载到本地」→ 解压到 `D:/GameMagic-projects/<name>/` → 成为自己的项目（**需本地已装平台 + 本地 agent**）| ✅ 完全离线、用自己的 agent / ❌ 占用户资源（时间/算力）|
| **云端版** | 打开原作链接 → 点「在线复制为我的项目」→ 在云端建副本 → 可直接改 | ✅ 零安装、快 / ❌ 要云端 agent、代码不在本地 |

##### 已拍板 / 未拍板

| # | 决策 | 状态 |
|---|---|---|
| 1 | 只有云端部署过的项目可被二次开发 | ✅ **已拍板**（兄弟 2026-12-09）|
| 2 | 二次开发者可用本地版或云端版 | ✅ **已拍板** |
| 3 | 源码包上传位置 | ⏸ **未定**（兄弟：「这个先不管」）|
| 4 | 副本与原作的关系（独立 vs 保留血缘） | ⏸ **未定**（`manifest.json` 预留血缘字段，默认不展示）|
| 5 | 作者能否禁止二次开发 | ⏸ **未定**（Pillowfort 的做法是「默认允许，且副本一旦创建永久保留」）|

##### 归属：**V0.3**（不进 V0.2b）

理由：牵涉云端发布链路（`sources/` 上传）+ 导入流程 + 版本兼容校验 + 血缘设计，四块都要设计，V0.2b（收口版）不该引入。

#### 13.8.7 学与不学（2026-12-09 二次修订）

| 项 | 结论 | 理由 |
|---|---|---|
| **矩形框选** | ⏸ **暂缓（以后再说）** | 兄弟 2026-12-09 三次拍板：**框选目前不做**。设计留档于 §13.8.9 |
| 草图 / 箭头 / 批注文字钉点 | ⏸ 暂缓 | 框选之前更不必谈 |
| ❌ 云端 Gemini | 不学 | 我们走本地 agent（隐私/离线/用户自己的 key） |
| ❌ 世界模型路线 | 不学 | 我们要确定性可部署的游戏 |
| ❌ 「AI 输出只是草图」的自我定位 | 不学 | 我们相反（A6 要强调的差异） |
| ❌ 「无限自由改任何品类」 | 不学 | 与 D33 冲突 |

#### 13.8.8 V0.2b 验收判据追加（在 §13.6 基础上）

| # | 追加判据 |
|---|---|
| 9 | **A3**：提交改动期间预览可操作 + 完成后有切换按钮 + 禁止自动切换 |
| 10 | **A4-1**：预览有「在这里改」，点击带出上下文（0 段 / N 段两种文案都对） |
| 11 | **A5**：模糊请求 → 2 个**可点击**引导项；点击后仍走提案确认 |
| 12 | **A6**：两句文案 grep 命中；全站无「任何游戏/无限自由/任意品类」夸大表述 |
| 13 | **暂缓项不得混入**：`grep "框选\|框选锚定\|remix\|二次开发" packages/gm-ui/src packages/gm-daemon/src` → **0 命中**（证明没有半成品实现） |
#### 13.6b 「加入功能」流程的验收判据（对应 §13.3 的 7 步）

| # | 判据 | 怎么验 |
|---|---|---|
| F1 | **用户只发起一次动作** | UI 上「加入功能」只有一个入口；不存在「应用」与「验证」两个分离的按钮 |
| F2 | **7 步全部自动执行** | 事件流里能看到 ①匹配 → ②生成 → ③静态检查 → ④起预览 → ⑤产物断言（→⑥E2E / ⑦截图 按需）的完整序列 |
| F3 | **默认走 BDD** | 能力清单里未声明 `verify.method` 的能力，一律按 BDD 跑（不默认跑 E2E/截图） |
| F4 | **断言落在渲染后页面** | 断言用的是 iframe 里的 DOM，**不是** `index.html` 的文件内容（用 CSS `display:none` 制造"文件对但看不见"的用例，必须被判失败） |
| F5 | **失败不冒充成功** | 产物断言失败时，报「改动写入了但页面上没生效」，且**不产生"已应用"状态** |
| F6 | **按需手段不空跑** | `verify.method="e2e"` 的能力才起 E2E；其他能力不得无条件跑 E2E（防止流程变慢） |
| **F7** | **代码审核必须跑** | 事件流里能看到 第7步 C1 首审 → 第8步按意见修 → 第9步 C1-r2 复审；审核者是**独立会话**不是执行者自审 |
| **F8** | **审核后回归必跑** | 第 8 步发生过时，第 9 步必须重跑第 5 步（及按需第 6 步）断言，报告里的"最后一次通过"必须是审核之后那次 |


#### 13.8.9 ⏸ 暂缓项设计留档（框选 + 二次开发）

> 兄弟 2026-12-09 三次拍板：**「框选和二次开发目前都不做，以后再说」**。
> 以下设计已经想清楚，留档备查，**不进任何版本计划**，实现前不用重新推导。

##### A. 框选锚定（原 A4-2）

**交互**：运行画面拖拽矩形框 → 高亮 + 输入条「要对它做什么？」→ 提交
**原理**（兄弟原话）：「通过 agent 截图分析，识别出框选了什么元素（如按钮、人物）→ 将该元素作为要修改的目标」

**🔴 硬约束（将来实现时必须守住）**：
1. **框选只解决「指哪个」，不解决「改成什么」** —— 做什么仍必须在能力清单内
2. 识别出的元素必须映射到能力清单内的**合法 target**（只能 `<main>` 内节点）
3. 框到工具栏/页面外、或识别不出 → **明确拒绝，不许猜**
4. 只做**矩形框选**；草图/箭头/批注钉点不在本轮

**三个待实测点（将来先探清，别猜）**：

| 环节 | 待核实 |
|---|---|
| 取帧 | 游戏是纯 canvas 还是 DOM → 决定前端 `toDataURL` vs daemon 侧 Playwright 截 iframe |
| 坐标 | `devicePixelRatio` 必须随框选矩形一起传给分析侧，否则框偏移 |
| 模型 | **hermes 是否支持图片输入** → 不支持则降级为文字描述 |

##### B. 二次开发（原 §13.8.6b 全部内容）

**核心结论**：**只有云端部署过的项目才能被他人二次开发**（代码在云端才可下载）；二次开发者用本地版或云端版均可。

| 原作者 | 原作状态 | 他人能否二次开发 |
|---|---|---|
| 甲 | 本地项目，未部署 | ❌ 不能（代码只在甲机器上） |
| 乙 | 本地项目，已部署到云端 | ✅ 能 |

**推论**：**部署 = 把源码送上云端 = 授权他人二次开发**。部署时须同时上传 `sources/`：
```
sources/
  ├─ index.html / module.json / package.json
  └─ .gamemagic/manifest.json
        templateVersion        ← 版本不符拒绝导入
        capabilitySetVersion   ← 缺能力要明确告知
        sourceProjectId / author （血缘，默认不展示）
```

**未决**：源码包上传位置 / 副本与原作关系（独立 vs 血缘）/ 作者能否禁止二次开发。
