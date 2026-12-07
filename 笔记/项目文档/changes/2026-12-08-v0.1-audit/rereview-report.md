# V0.1 复审报告（G13）

- 复审对象：`c003f64`（修复）相对 `cef8559`（首审）
- 首审报告：`笔记/项目文档/changes/2026-12-08-v0.1-audit/audit-report.md`
- 复审方式：静态审阅 + 独立起 daemon（`GM_PORT=43921/43922`，临时 `GM_PROJECTS_DIR`）实测 5 个 PoC + 跑单测/类型/4 个验收脚本
- 约束遵守：未做 git 操作；除第四节第 1、3 条的**临时验证**外未改代码，临时改动均已还原（`git status` 干净，见第四节）

---

## 一、四问回答

### 1. 首审 16 条逐条状态

| # | 首审问题（摘要） | 结论 |
|---|---|---|
| 1 | 需求原文 XSS（写入 index.html/README） | ✅已修（HTML/Markdown 转义，实测 PoC P1 通过） |
| 2 | URL `projectId` 路径穿越 | ✅已修（解码后校验 + `path.relative`，实测 P2 三种编码全 400） |
| 3 | 部署 `shell:true` 命令注入 | ✅已修（`shell:false` + id 白名单，实测 P3 400 且无 INJECTED）；⚠️但引入回归 N1 |
| 4 | CORS 不拒绝外来 Origin | ✅已修（非 GET/HEAD 外来 Origin → 403，P4 通过） |
| 5 | `"de"+"ploy"` 字符串拼接规避 | ✅已修（源码移除；边界脚本加严并能抓到该类拼接） |
| 6 | undo 建项目留僵尸（仍列出、run 坏页） | ✅已修（改用首审允许的 revoked 方案：列表隐藏、run/deploy 拒绝；但 commit message 与实现不符，见 N2） |
| 7 | undo 后 index/事件与快照不一致 | ✅已修（`index=cp.step` + `task.undo.undoneSteps` + UI 标「已撤销」） |
| 8 | 部署失败 UI 丢弃本地回退 URL | ✅已修（渲染 `file://` 回退链接，代码层确认，未做浏览器渲染验证） |
| 9 | `startsWith` 路径前缀穿越（daemon + 模板） | ✅已修（两处均改 `path.relative`，P5 与模板实测 404/403） |
| 10 | 失败事件类型 `error` 且建项目失败落空 | ✅已修（`error.run/error.deploy/error.create`，建项目失败落事件） |
| 11 | E2E 无浏览器渲染、README 未写 | ✅已修（README 第 13 条明写） |
| 12 | daemon 用相对源码路径引 kernel/shared | ✅已修（改包名 `gm-kernel`/`gm-shared` + jest mapper，运行态验证通过） |
| 13 | undo 不删 checkpoint 目录 | ✅已修（`fs.rmSync(target.dir)`，单测断言） |
| 14 | `lerna.json` 死配置 / esbuild 未说明 | ✅已修（删除 `lerna.json`；README 注明 esbuild 非 webpack/vite） |
| 15 | `ACTION` 恒等抽象 + `DEV_ORIGIN` 死配置 | ✅已修（恒等抽象已删；`DEV_ORIGIN` 加注释说明用途） |
| 16 | 三处事件类型重复、无联合类型 | ✅已修（`gm-shared` 定义 `GmEventType` 联合，kernel/UI 复用） |

### 2. 修复有没有引入新问题？

有 **1 个功能性回归** + 若干 🟢 级观察。最重要的是 **N1：`#3` 的修法把 `shell:true` 去掉后，Windows 上 `tcb` 是 `.cmd` shim，`spawnSync("tcb", …, {shell:false})` 直接 `ENOENT`，真实（非 dry-run）部署在 Windows 上 100% 失败并回退本地 URL**。这是「安全修复正确、但 Windows 可执行性被打断」，且现有验收只用 `GM_DEPLOY_DRY_RUN=1`，**测不到**。详见第五节 N1 及第三节字面输出。

其余为：commit 声称与实际不符（N2）、未跟踪的旧 `dist` 残留旧 `"de"+"ploy"`（N3）、UI undo 后不自动刷新列表（N4）、`toProjectId` 与部署 `SAFE_ID` 字符集不一致导致部分项目名无法部署（N5）、边界脚本覆盖盲区（N6）。均为 🟢，不阻塞安全结论。

### 3. 有没有「改断言变绿」或规避审核？

**没有发现。** 逐项核查：

- `git diff cef8559..c003f64 -- scripts/ packages/*/test/`：断言**整体加强**，无削弱。
  - `verify-flow.mjs:173-214` 从「只看占位符」升级为校验 `undo.index==checkpoint.step`、`task.undo.toStep`、`undoneSteps`、撤销后不在列表、撤销后 run 被拒。
  - `create-project.feature/.test.ts` 新增「不在列表」「task.undo 且 index 与快照步号一致」。
  - `state.test.ts` 新增 index 对齐 + checkpoint 目录被删。
  - `security.test.ts` 新增 XSS/穿越/注入/Origin/静态穿越 9 个用例。
  - 仅 `checkpoint.test.ts:11`/`events.test.ts` 把事件字符串改成联合类型内的值（语义未削弱）；`verify-skeleton.mjs` 删掉 `lerna.json` 存在性（因该文件已删），非安全断言。
- **`"de" + "ploy"` 是否再犯**：源码 `packages/gm-daemon/src`、`packages/gm-kernel/src` grep 无 `deploy`/`new-game`/`run-game`，无拼接。`server.ts` 改为 `flowRoute("ship")`，路由 `deploy` 来自 `flow-deploy/module.json`（数据驱动，符合首审 B 段「路由名可接受」）。
- **`verify-kernel-boundary.mjs` 真本事**：临时在 kernel 插入 `"de" + "ploy"` → 脚本 `FAIL`（见第三节）；还原后 `PASS`。**注意**：它只抓 `+` 和 `[...].join("")`，对模板字符串 / `.concat()` / `String.fromCharCode()` / 跨行拼接 / `dist` 产物**不覆盖**（N6）。
- 唯一需要点名的「表述不实」是 commit message 对 #6 的措辞（N2），不是代码层面改断言。

### 4. 能不能进 M？

**安全阻塞项已清零（5/5 PoC 通过、单测/类型/4 脚本全绿），但建议先再修 1 条 N1（Windows 部署回归）。** 若产品接受「V0.1 真实部署在 Windows 不保证、只保证本地回退」并写入 README，则 N1 可降级为已知限制，即可直接进 M。

---

## 二、三态判定表（16 行）

| # | 级别 | 首审问题（摘要） | 三态 | 证据（file:line） | 我的验证方式 |
|---|---|---|---|---|---|
| 1 | 🔴 | 需求原文 XSS | ✅已修 | `platform-modules/flow-new-game/index.js:4-11,13-15,17-26,43-44`；`templates/game-scaffold/index.html:18` | 实跑 P1：`requirement="<script>alert(1)</script>"` → `indexHasRawScriptAlert=false`、`indexHasEscapedLtScript=true`、README 同样转义；`security.test.ts:83-104` 通过 |
| 2 | 🔴 | URL projectId 穿越 | ✅已修 | `packages/gm-daemon/src/server.ts:175-189`；`packages/gm-daemon/src/core.ts:76-96`（拒绝 `..`、`/ \ :`、控制符 + `path.relative` 断言；`storeFor` 二次校验） | 实跑 P2：`%2e%2e%2f`/`..%2f`/`%2e%2e%5c` 全 `400`，均 `leakedSentinel=false`；`security.test.ts:106-113` |
| 3 | 🔴 | 部署 `shell:true` 命令注入 | ✅已修（注入已封；但见 N1 回归） | `platform-modules/flow-deploy/index.js:5-18`（`SAFE_ID`/`SAFE_TARGET`/`assertSafeTarget`）、`:34-40`（`shell:false`） | 实跑 P3：目录 `a&mkdir INJECTED &` → `400`、`injectedInProjectsRoot=false`、`injectedInProjectDir=false`；`security.test.ts:126-151` |
| 4 | 🟡 | CORS 不拒绝外来 Origin | ✅已修 | `server.ts:35-51`（`originAllowed`/`applyCors`）、`:139-145`（非 GET/HEAD 校验） | 实跑 P4：`Origin: http://evil.example` POST → `403 Origin 不被允许`；`security.test.ts:115-124`。残留：同源判定依赖 Host（DNS rebinding 未覆盖）、无 Origin 的本地请求仍放行（README 已记为已知缺口） |
| 5 | 🟡 | `"de"+"ploy"` 规避边界脚本 | ✅已修 | `server.ts:8,191,204-206`（改 `flowRoute("ship")`）；`scripts/verify-kernel-boundary.mjs:26-37,70-79` | grep 源码无 `deploy`/拼接；临时插 `"de" + "ploy"` → `FAIL boundary … suspicious string concatenation`；还原 → `PASS`；覆盖盲区见 N6 |
| 6 | 🟡 | undo 建项目留僵尸 | ✅已修（revoked 方案；commit 措辞不符见 N2） | `core.ts:127-129`（`isRevoked`）、`:149-151`（列表过滤）、`:282-284`/`:293-295`（run/deploy 拒绝）、`:315-325`（置 revoked + `project.revoked`）；`README.md:57` | 实测 undo：`listedAfter=false`、`config.revoked=true`、`runStatus=400`；`create-project.test.ts:51-53`、`verify-flow.mjs:204-214`。注意：目录**仍存在**（设计如此），事件是 `project.revoked` 非 `project.removed` |
| 7 | 🟡 | undo 后 index/事件不一致 | ✅已修 | `packages/gm-kernel/src/state.ts:33-46`（`index=cp.step`）；`core.ts:305-313`（`undoneSteps` + `task.undo`）；`packages/gm-ui/src/main.tsx:175-192,278-288` | 实测 `undo.result.index=2`、`task.undo={fromStep:4,toStep:2,undoneSteps:["replace-requirement","init-meta"]}`；`state.test.ts:15-36`、`verify-flow.mjs:180-202` |
| 8 | 🟡 | 部署失败 UI 丢弃回退 URL | ✅已修 | `main.tsx:141-144`（`setFallbackUrl`）、`:214-218`（链接）、`:315-323`（预览） | 读代码确认；daemon 部署失败返回 `url:file://…` 已实测（见 N1 输出），UI 将该 URL 渲染为可点链接。**未做浏览器渲染验证**（README 第 13 条已声明） |
| 9 | 🟡 | `startsWith` 路径前缀穿越 | ✅已修 | `server.ts:78-98`（`isWithin`+`serveStatic`）；`templates/game-scaffold/server.cjs:8-11,25` | P5 实跑：`/%2e%2e%2fpackage.json` 等三种编码均 `403`、`leakedUiPkg=false`；模板 `server.cjs` 起真实服务请求兄弟目录 `..%2fproj-evil%2fsecret.txt` → `404 not found`；`security.test.ts:153-156` |
| 10 | 🟡 | 失败事件类型/建项目失败不落事件 | ✅已修 | `platform-modules/flow-run-game/index.js:48`；`flow-deploy/index.js:14,50`；`core.ts:232-250,259-274`；`gm-shared/src/index.ts:10-12` | `create-errors.test.ts` 覆盖重复名/缺需求均落 `error.create`；run/deploy 改 `error.run/error.deploy`。缺名路径代码覆盖但无专门断言（小缺口） |
| 11 | 🟡 | E2E 无浏览器渲染、README 未写 | ✅已修 | `README.md:56`（第 13 条）、`:48`（Origin 口径） | 读 README；`verify-e2e.mjs` 日志也明示 `Playwright not used` |
| 12 | 🟢 | daemon 相对源码路径引 kernel/shared | ✅已修 | `core.ts:4-13`（`from "gm-kernel"`/`"gm-shared"`）；`packages/gm-daemon/package.json` deps；`jest.config.cjs` moduleNameMapper | `verify-flow.mjs` 用真实 `node --import tsx` 启动并跑通，证明运行时包名解析正常 |
| 13 | 🟢 | undo 不删 checkpoint 目录 | ✅已修 | `packages/gm-kernel/src/state.ts:38-42`（`fs.rmSync(target.dir)`） | `state.test.ts:31-32` 断言 `listCheckpoints==0` 且 `cp.dir` 不存在；实测 undo 后 `checkpoints=[]` |
| 14 | 🟢 | `lerna.json` 死配置 | ✅已修 | 文件已删；`scripts/verify-skeleton.mjs` 移除该项；`README.md:44` | `ls lerna.json` → absent；`verify-skeleton` PASS（26 项/4 包） |
| 15 | 🟢 | `ACTION` 恒等抽象 / `DEV_ORIGIN` 死配置 | ✅已修 | `core.ts` 无 `ACTION`（grep 仅未跟踪 `dist` 有旧代码，见 N3）；`config.ts:4` 注释说明 5173 用途 | grep `const ACTION=` 在 `src` 无命中；类型检查通过 |
| 16 | 🟢 | 三处事件类型重复、无联合类型 | ✅已修 | `gm-shared/src/index.ts:1-21`（`GmEventType` 联合 + `GmEvent`）；`gm-kernel/src/types.ts:1,8`；`gm-ui/src/main.tsx:3` | kernel/UI 复用共享类型；单测事件字符串改为联合类型内值，`yarn typecheck` 通过 |

---

## 三、5 个 PoC 复验结果（独立 daemon，独立端口/目录）

启动：`GM_PORT=43921 GM_PROJECTS_DIR=<TEMP>/.../projects GM_REPO_ROOT=D:/Github/GameMagic node --import tsx packages/gm-daemon/src/index.ts`
（`http.request` 直发原始 path，规避 fetch/URL 的 `..` 规范化）

```
P1.status: 201
P1.indexHasRawScriptAlert: false
P1.indexHasEscapedLtScript: true
P1.readmeHasRawScript: false
P1.readmeHasEscaped: true

P2[%2e%2e%2f].status: 400
P2[%2e%2e%2f].leakedSentinel: false
P2[..%2f].status: 400
P2[..%2f].leakedSentinel: false
P2[%2e%2e%5c].status: 400
P2[%2e%2e%5c].leakedSentinel: false

P3.status: 400
P3.body: "{\"error\":\"项目 id 不合法，拒绝部署\"}"
P3.injectedInProjectsRoot: false
P3.injectedInProjectDir: false

P4.status: 403
P4.body: "{\"error\":\"Origin 不被允许\"}"

P5[/%2e%2e%2fpackage.json].status: 403
P5[/%2e%2e%2fpackage.json].leakedUiPkg: false
P5[/..%2fpackage.json].status: 403
P5[/..%2fpackage.json].leakedUiPkg: false
P5[/%2e%2e%5cpackage.json].status: 403
P5[/%2e%2e%5cpackage.json].leakedUiPkg: false
```

**P1–P5 全部符合期望。** 另外基线自检：`yarn test` = 6 suites / 17 tests passed；`yarn typecheck` Done；4 个验收脚本均 PASS。

---

## 四、额外三件事的结论

### 1. `verify-kernel-boundary.mjs` 真本事（临时插桩，已还原）

临时在 `packages/gm-kernel/src/state.ts` 顶部插入 `const __BOUNDARY_PROBE__ = "de" + "ploy";`：

```
FAIL boundary: 1 violation(s)
 - packages\gm-kernel\src\state.ts:6 suspicious string concatenation: const __BOUNDARY_PROBE__ = "de" + "ploy";
exit=1
```

删除该行后：

```
PASS boundary: kernel 279 lines, no business words, no module imports, daemon clean, no obfuscation
exit=0
```

**已还原**（`git status` 无变更）。结论：对 `"de" + "ploy"` 这类拼接**确实有效**。盲区：模板字符串、`.concat()`、`String.fromCharCode()`、跨行拼接、以及 `dist/` 构建产物不被扫描（N6）。

### 2. undo 语义（#6/#7）

实测（新建 → undo）：

```
undo.dirExistsBefore: true
undo.status: 200
undo.result: {"steps":["create-dir","copy-template","snapshot","replace-requirement","init-meta"],"index":2,"checkpoints":[]}
undo.dirExistsAfter: true          ← 目录仍在（revoked 方案，非物理删除）
undo.configExistsAfter: true
undo.config: {...,"revoked":true}  ← config 保留并标 revoked
undo.listedAfter: false            ← GET /api/projects 不含它
undo.eventTypes: ["task.started","step.done","project.created","task.done","task.undo","project.revoked"]
undo.hasTaskUndo: true
undo.hasProjectRevoked: true
undo.hasProjectRemoved: false      ← 没有 project.removed（类型里定义了但从未发出）
undo.undoEvent: {"fromStep":4,"toStep":2,"undoneSteps":["replace-requirement","init-meta"]}
undo.runStatus: 400
undo.runBody: "{\"error\":\"项目已撤销，无法运行\"}"
```

结论：首审 #6 的核心危害（仍列出、run 坏页）已消除，且这正是首审给出的两个允许方案之一（revoked）。UI 时间线据 `task.undo.undoneSteps` 回退（`main.tsx:175-192,278-288`）。**但 commit message 说「删整个项目目录（project.removed 事件）」与实现不符**（N2）；另 UI 在 undo 后不会自动刷新项目列表（N4）。

### 3. 测试是否真的变强了 / 可证伪（临时改坏，已还原）

- **断言方向**：见第一问第 3 点，整体加强，无削弱。
- **XSS 测试可证伪**：临时把 `escapeHtml` 改成恒等 `return String(value);` → `security.test.ts`：

```
Test Suites: 1 failed, 1 total
Tests:       2 failed, 7 passed, 9 total
```

  还原后 → `9 passed`。

- **路径穿越测试可证伪（且存在双层防御）**：先只注释 `server.ts` 路由里的 `assertProjectId`，9 个测试**仍全 PASS**（因为 `core.ts:storeFor` 还有第二层校验）。再把 `storeFor` 的校验也注释掉 → 3 个穿越用例失败、`SENTINEL_PARENT` 被读到：

```
Tests: 3 failed, 6 passed, 9 total
expect(res.body).not.toContain("SENTINEL_PARENT")
Received array: [400, 403] / Expected value: 200 …
```

  两处均**已还原**，再次 `yarn test` 6 suites / 17 tests passed。结论：安全测试真能证伪，且穿越防护是 defense-in-depth。

---

## 五、新发现的问题

| # | 级别 | 位置 | 问题 | 证据 | 建议 |
|---|---|---|---|---|---|
| N1 | 🟡 | `platform-modules/flow-deploy/index.js:34-40` | **Windows 部署回归**：`shell:false` 下 `tcb` 是 npm 的 `.cmd` shim，Node `spawnSync` 无法直接执行 → `ENOENT`，真实（非 dry-run）部署在 Windows 上必然失败并回退本地 URL | `spawnSync("tcb",["--version"],{shell:false})` → `status=null error=ENOENT`；`shell:true` → `status=0`；`tcb.cmd` + `shell:false` → `EINVAL`；直接 `run()` 非 dry-run → `{"ok":false,"error":"spawnSync tcb ENOENT"}`。验收只用 `GM_DEPLOY_DRY_RUN=1`（`verify-flow.mjs:21`），测不到 | 保留严格白名单校验的同时恢复可执行性：解析并 spawn 实际入口（`tcb.cmd` 走受控 `cmd.exe /c` 或 `cross-spawn`），或先 `which/where tcb` 再按其类型执行；并补一个非 mock 的 Windows spawn 冒烟测试 |
| N2 | 🟢 | commit `c003f64` message；`core.ts:315-325` | commit 声称 #6「删整个项目目录（project.removed 事件）」，实际是置 `revoked` + 发 `project.revoked`，目录仍在；`gm-shared` 的 `project.removed` 类型从未使用 | 第四节 #2 输出 `dirExistsAfter=true`、`hasProjectRemoved=false`、`hasProjectRevoked=true`；`grep '"project.removed"'` 仅类型定义 | 修正 commit 措辞；未用的 `project.removed` 要么删除要么真正实现 |
| N3 | 🟢 | `packages/gm-daemon/dist/src/server.js:42` | 工作区遗留**未跟踪**的旧构建产物仍含 `const SHIP_ACTION = "de" + "ploy";` 与 `ACTION` 恒等抽象；虽被 `.gitignore` 忽略、运行时不加载（daemon 走 `src`），但会误导 grep，且边界脚本不扫 `dist` | `git ls-files packages/gm-daemon/dist` → 0；`grep -rn '"de" + "ploy"' packages/gm-daemon/dist` 命中 `server.js:42` | 清理 `dist/`；边界脚本可选择性扫描构建产物或 CI 先清理 |
| N4 | 🟢 | `packages/gm-ui/src/main.tsx:80-82,153-170` | undo 后 UI 不刷新项目列表：SSE 只在 `project.created`/`task.done` 刷新，`undo()` 只 `loadEvents`，不 `refreshProjects`；被撤销项目仍显示在列表，点 run 才报「已撤销」 | grep：`refreshProjects()` 调用点仅 `:61,:81,:102`；`undo()` 未调用 | undo 成功后 `await refreshProjects()`，并在 `project.revoked`/`task.undo` 事件时刷新/清除选中 |
| N5 | 🟢 | `core.ts:98-107` vs `flow-deploy/index.js:5-6` | `toProjectId` 不替换 `&` 与非 ASCII（如中文），而部署 `SAFE_ID=/^[A-Za-z0-9._-]+$/` 更严 → 此类项目名可创建但**无法部署**（400「项目 id 不合法」）。UI 自动命名 `project-<ts>` 规避，故正常路径不触发 | 规则对比；`toProjectId` 仅替换 `[\\/:*?"<>|]` 与空白 | 统一字符集：要么 `toProjectId` 归一化为 ASCII slug，要么部署复用同一校验 |
| N6 | 🟢 | `scripts/verify-kernel-boundary.mjs:28-37` | 拼接检测仅覆盖 `+` 与 `[...].join("")`，不覆盖模板字符串 / `.concat()` / `fromCharCode` / 跨行；不扫 `dist` 与 `platform-modules`/`game-modules` | 读脚本；插入 `"de" + "ploy"` 可抓（已验证） | 后续可换 AST 扫描或补正则；当前对已发生的那类规避有效 |

> 说明：N1 是**代码回归**；N2–N6 为文档/清理/UX 边角，不影响安全结论。

---

## 六、结论

**安全阻塞项：0 条（首审 3 个 🔴 全部真修，5/5 PoC 通过）。** 16 条首审问题均达「已修」，断言整体加强、可证伪、无「改绿」/规避行为；临时验证改动均已还原（`git status` 干净）。

**但存在 1 条修复引入的功能回归 N1：Windows 上真实部署因 `shell:false` 无法执行 `tcb.cmd` 而必然 `ENOENT` 回退。** 由于部署是 V0.1 声明能力，且现有验收用 dry-run 掩盖了它，建议进 M 前修掉：

需再修清单（按优先级）：
1. **N1（🟡，建议必修）** — 恢复 Windows 真实部署可执行性，同时保持无 shell 注入（严格 id 白名单已具备）。
2. N2–N6（🟢，可 M 后清理）— 修 commit 措辞/删除未用 `project.removed`、清理 `dist`、undo 后刷新 UI 列表、统一项目名/部署字符集、扩展边界脚本覆盖。

**判定：需再修 1 条（N1）。** 若产品明确「V0.1 真实部署在 Windows 不保证、只保证本地回退」并写入 README，则 N1 可降级为已知限制，届时**可进 M**。
