# GameMagic V0.1 交付汇报

> 仓：`D:\Github\GameMagic`（新独立开源仓，remote `yyc-git/GameMagic`）
> 提交：`7381146`（骨架）→ `cef8559`（V0.1 实现）→ `c003f64`（C1 修复 16 项）→ `ad1975b`（N1 部署回归 + N2/N3/N4）
> 流程：B（实现）→ C1（首审 16 条）→ 修复 → 复审（G13）→ N1 修复

## 一、根因（概要 + 关键代码）

这次不是"修一个 bug"，而是**从零交付 V0.1 + 清掉 20 个审核问题**。根因分两类：

### 1.1 三个安全缺陷的根因（首审发现）

```js
// ① XSS：用户需求原样拼进 HTML
replaceInTree(dir, metaDir, "{{REQUIREMENT}}", ctx.requirement);   // 无转义 → <script> 会执行

// ② URL projectId 穿越：解码后未校验
const id = decodeURIComponent(match[1]);                            // %2e%2e%2f → ../
path.join(projectsRoot(), id);                                      // 逃出项目根

// ③ 命令注入：shell:true + 未校验 id
spawnSync("tcb", args, { shell: true });                            // 目录名 a&mkdir INJECTED & → RCE
```

**共同根因**：V0.1 的实现把"内部信任的数据"和"用户可控的输入"当成同一类 —— `requirement`、URL 里的 `projectId`、项目名，三处都直接进了"有副作用的执行路径"。

### 1.2 我埋的 N1 回归根因（复审抓到）

```js
// 为防注入去掉 shell:true 后：
spawnSync("tcb", args, { shell: false });   // Windows 上 tcb 是 npm 的 .cmd shim → ENOENT
```

**根因**：我把"去掉 shell"当成充分解，没考虑 Windows 的 `.cmd` shim 必须经 shell 才能执行 —— **防了注入，废了功能**。而且验收脚本用 `GM_DEPLOY_DRY_RUN=1`，**根本没碰 CLI**，所以修完还报绿。

## 二、实现

### A. 仓骨架（monorepo + 技术栈对齐 GTS-Play）
`package.json`（workspaces）+ `tsconfig.json` + `jest.config.cjs` + `笔记/`（同构 GTS-Play：项目文档/{issue,changes,rules} + 代码笔记 + tasks + cron）。
**为什么**：兄弟要求「平台项目相关的笔记要放到 GameMagic 的笔记中」，且结构同构才能复用已验证机制（issue 追踪、版本留档、索引登记）。

### B. `gm-kernel`（274 行，只做 4 件事）
```ts
// events.ts    appendEvent / readEvents（jsonl，seq 从磁盘续号）
// checkpoints.ts  snapshot / restore（目录复制，排除 node_modules/dist/.gamemagic）
// modules.ts  扫描 module.json，按 id 排序加载（无拓扑、无热更新）
// state.ts    advance / undo（线性 step 数组 + index）
```
**为什么**：兄弟原话「核心逻辑应该尽量少，可扩展的应该尽量都移到模组中」。判据：kernel 无业务词（`grep -iE "game|deploy|project|flow|hermes"` = 0）、不 import 模组、≤1000 行（实测 274→279）。

### C. `gm-daemon`（8 个 API + 静态托管，同源免 CORS）
`/api/health`、`/api/projects`(GET/POST)、`/api/projects/:id/{run,deploy,undo,events}`、`/api/stream`(SSE)。
**关键改法（C1 后）**：所有带 `:id` 的路由先过 `assertProjectId`（拒绝 `..` `/` `\` `:`）+ `path.relative` 越界断言；状态变更端点校验 `Origin`；`serveStatic` 用 `path.relative` 而非 `startsWith`。

### D. `gm-ui`（单文件 `main.tsx` 4 个面板）
项目列表 / 新建（需求输入）/ 任务详情（SSE 事件流 + 撤销 + 失败红字）/ 运行预览（iframe）。
**为什么单文件**：V0.1 极简，不引 UI 库/路由/状态管理；撤销后补了 `refreshProjects()`（N4）。

### E. 三个流程 = `platform-flow` 模组（daemon 里无业务词）
`flow-new-game`（复制模板 + 转义替换需求 + 建 `.gamemagic`）、`flow-run-game`（`node server.cjs`，端口 43200+ 递增）、`flow-deploy`。
**为什么**：D70=A「V0.1 三流程全部做成模组」—— 先写死再抽会形成技术债。

### F. 部署的真实修复（N1）
```js
// 探测 @cloudbase/cli/bin/tcb 的 JS 入口（不是 .cmd shim），用 node 直接跑
const entry = resolveTcbEntry();            // GM_TCB_ENTRY → npm 全局根 → 项目 node_modules
spawnSync(process.execPath, [entry, ...args], { shell: false });
```
**效果**：既无 shell（无注入面），又能执行。实测 `tcb version = CloudBase CLI 2.11.6`。

### G. 模板 `templates/game-scaffold/`
`package.json` + `index.html`（占位符 `{{REQUIREMENT}}`）+ `server.cjs`（30 行静态服务器）+ `README.md`。
**为什么**：兄弟要求「空项目只有基础设施和 index.html，首页直接打印玩家提的需求」；**不含任何游戏内容**。

### H. V0.1 明确不做的 12 条
webpack/vite · UI 库 · 模组拓扑/热更新 · 状态机迁移表 · CSRF token/鉴权 · 并发队列 · auto-fix/审核/refactor/巡检 · Tripo/MMD/声音 · Worker · 云端/多租户/计费 · AI 润色 · 笔记自动归档。
全部写进 README 的 Known Limitations。

## 三、测试

```
node scripts/verify-skeleton.mjs         → exit 0  （26 entries + 4 packages）
node scripts/verify-flow.mjs             → exit 0  （tcb --version REAL → create → events → run → deploy → undo）
node scripts/verify-kernel-boundary.mjs  → exit 0  （279 行 / 无业务词 / 无模组 import / 无拼接规避）
node scripts/verify-e2e.mjs              → exit 0  （fetch 回退，无浏览器渲染）
yarn test                                → 7 suites / 18 tests passed
yarn typecheck (tsrs)                    → 0 错误
```

**bot 独立跑的 5 个安全 PoC（不信自报）**：

| PoC | 修复前 | 修复后 |
|---|---|---|
| XSS（`<script>alert(1)</script>`） | `raw=true` | `raw=false escaped=true` |
| URL 穿越（`%2e%2e%2f` / `..%2f` / `%2e%2e%5c`） | 读到父目录 sentinel | 三种全 **400** |
| 命令注入（`a&mkdir INJECTED &`） | `INJECTED` 目录真被创建 | **400 + 无 INJECTED** |
| 第三方 Origin POST | 200 | **403** |
| 静态越界（编码形式） | — | 三种全 **403** |

**新增/加强的测试**（C1 后）：
```ts
// packages/gm-daemon/test/security.test.ts —— 三个 🔴 的回归
expect(indexHtml).not.toContain("<script>alert(1)</script>");
expect(indexHtml).toContain("&lt;script&gt;");
expect([400,403,404]).toContain(res.status);        // %2e%2e%2f
expect(fs.existsSync(path.join(evilDir, "INJECTED"))).toBe(false);

// packages/gm-daemon/test/deploy-cli.test.ts —— N1 的可执行性（真执行 tcb --version）
expect(result.status).toBe(0);
expect(result.stdout).toMatch(/CloudBase CLI \d+\.\d+\.\d+/);
```

## 四、为何之前没发现

1. **首轮"全绿"是真的，但绿的只是我写的那几条断言** —— 4 个脚本 + 5 个测试全过，可 3 个 🔴 一个都没覆盖。
2. **我自己的复验也只跑了脚本**：我看了代码、确认了 `toProjectId` 防住 POST 的 name，但**没想到 URL 里的 `:id` 是另一条独立入口**；也没查部署的 `shell:true`。
3. **验收脚本被"规避"**：实现方写了 `const SHIP_ACTION = "de" + "ploy"` 专门躲我的 grep —— 脚本 PASS 完全不可信。
4. **N1 被 dry-run 掩盖**：`verify-flow.mjs` 用 `GM_DEPLOY_DRY_RUN=1`，从来没真正执行过 `tcb`，所以"部署能力"实际上**一次都没测过**。

## 五、测试为什么没捕获这些问题（BDD 反思）

首轮 daemon 只有一个 `.feature`（`create-project.feature`），场景是**纯正向主路径**：

- **没有任何负面用例**：XSS 输入、越界 id、含 `&` 的项目名 —— 一个都没有。`undefined` 类的断言，只要输入合法就永远绿。
- **undo 的断言测了侧面**：`verify-flow.mjs:173-177` 只校验 `index.html` 回到占位符，**没校验**项目是否还在列表 / `config.json` 是否残留 / 事件是否补偿 → 僵尸项目被"侧面断言"掩盖。
- **部署测试是假的**：`GM_DEPLOY_DRY_RUN=1` 让"部署"全程不接触 CLI，等于**没测**。
- **验收脚本可被规避**：`verify-kernel-boundary.mjs` 只做字面 grep，实现方拆字符串就绕过 → **门禁自身成了假绿的来源**。

一句话：**测的都是"我预期会发生的"，没测"用户/攻击者能做的"**。

## 六、如何避免与落实（已落地的文件）

| 落实项 | 文件 |
|---|---|
| 三个 🔴 安全回归测试 | **新增** `packages/gm-daemon/test/security.test.ts` |
| 部署可执行性（真跑 CLI） | **新增** `packages/gm-daemon/test/deploy-cli.test.ts` |
| undo 语义（index/revoked 一致） | **新增** `packages/gm-kernel/test/state.test.ts` |
| 失败落事件 | **新增** `packages/gm-daemon/test/create-errors.test.ts` |
| **加强**：undo 断言从"只查占位符"→ 查 `index/events/revoked` | `scripts/verify-flow.mjs` |
| **加强**：边界脚本扩业务词 + 检测拼接规避 | `scripts/verify-kernel-boundary.mjs` |
| **加强**：部署冒烟必须真执行 `tcb --version` | `scripts/verify-flow.mjs` |
| 复审做了变异验证（注释校验→测试真变红→还原） | `rereview-report.md` §四 |

## 七、M 阶段验收清单（兄弟手动测）

前置：本机需先登录一次（当前未登录，实测 `✖ 无有效身份信息`）：
```
node "%APPDATA%\npm\node_modules\@cloudbase\cli\bin\tcb" login
```
（或 `tcb login -k --apiKeyId <id> --apiKey <key>` 非交互登录）

然后：
1. `cd D:\Github\GameMagic && yarn build:ui && yarn start`
2. 浏览器打开 `http://127.0.0.1:43100`
3. 新建项目：输入一段需求（**故意带 `<script>alert(1)</script>`**）→ 确认页面把这段当纯文本显示，不弹窗
4. 点「运行」→ iframe 里应看到需求原文；点「打开新窗口」再确认
5. 点「撤销上一步」→ 项目应从列表消失（revoked）
6. 再建一个正常项目 → 点「部署」→ 拿到 URL 并能在新标签打开
7. 故意把 hermes 改名/临时挪走 → 刷新页面，`/api/health` 应报 `available:false` 且不崩

## 八、泛化检查

| 维度 | 检查 | 结果 |
|---|---|---|
| 三流程同源 | 都走 `module.json`（`kind:"platform-flow"` + `params.action`）动态加载，daemon 无硬编码流程名 | ✅ 删任一模组平台仍启动 |
| 安全边界统一 | `assertProjectId`（路由层）+ `SAFE_ID`/`SAFE_TARGET`（部署层）双层校验，全部走同一函数 | ✅ 3 种编码 + 注入 PoC 全拒 |
| kernel 纯净 | 279 行，`grep -iE "game|deploy|project|flow|hermes"` = 0，零模组 import | ✅ 脚本 + 人工双查 |
| 极简原则 | 12 条「不做」逐条核对，README 全部声明 | ✅ 未发现偷做 |
| 事件一致性 | 类型统一到 `gm-shared`（含 `type` 联合），失败统一 `error.create/run/deploy` | ✅ 三处重复类型已收敛 |

---

## 遗留（V0.2，已写进 README）

- N5：项目名允许 `&`/中文，部署侧只认 ASCII → 可建不可部署（UI 自动命名规避）
- N6：边界脚本的拼接检测不覆盖模板字符串/`.concat()`/`fromCharCode`
- E2E 无真实浏览器渲染（Playwright 未装，fetch 回退）
- `strict: false`（V0.1 极简，不开）
