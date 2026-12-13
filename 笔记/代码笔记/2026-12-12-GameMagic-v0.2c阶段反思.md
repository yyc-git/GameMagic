# GameMagic v0.2c 阶段反思

> 2026-12-12，V0.2c + 游戏模组体系第一部分收尾时写。
> 目的不是记流水账，是**找出「形式对、语义错」的复现模式**。

---

## 一、这轮做了什么

平台模组从「代码模组」变成「纯数据模组」；协议按种类分包；删掉 3 个旧 flow-*；游戏模组同样纯 JSON 化 + 协议分包 + 内核框架；测试组织对齐 GTS-Play。

8 个实现提交 + 5 轮审核/修复，最终 216 tests / 9 门禁 / E2E 10/10。

---

## 二、七个错，按严重度

### 🔴 1. 提交时漏了仓根 `game-modules/`

**发生了什么**：我 `git add -- packages/ platform-modules/ specs/ scripts/ asset-lib/`，**漏了 `game-modules/`**。结果仓根那份 `game-ui-home/module.json` 还是旧的 `kind: game.ui`，而 `asset-lib` 模板那份已经改成 `game.page` → 内核匹配不到 → **提交态跑不起来**。

**为什么没发现**：我所有验证都在**工作区**做（`yarn test` / E2E / 探针），工作区是改过的。C1-r2 复审在**干净 checkout** 上验，才发现。

**教训**：**「工作区绿」≠「提交态绿」**。提交后要么 `git stash` + 重跑，要么至少 `git show HEAD:<关键文件>` 抽查。

**已固化**？⬜ 还没。应在 `gts-dev-feat` / `gts-dev-fix` 的 M 阶段加一条：**M 前 `git status --porcelain` 必须为空 + 关键文件 `git show HEAD:` 抽查**。

### 🔴 2. 「纯 JSON」被我做成「只有一个 module.json」

**发生了什么**：兄弟说「游戏模组也完全应该只有 json 啊，要跟平台模组一样啊」→ 我把 `game-ui-home/` 做成了**只有一个 `module.json`**，把 `package.json`、`src/` 全删了。兄弟接着纠正：「应该跟平台模组一样，有 src/、package.json 等啊」。

**根因**：我按**字面**理解「只有 json」，没看**对照物**（平台模组实际长什么样）。

**对照物实际是**：
```
platform-modules/platform-edit/
  module.json      清单
  package.json     包元数据
  src/module.json  内容
```

「纯 JSON」= **`src/` 里没有代码**，不是「不需要包结构」。

**教训**：**「跟 X 一样」这类要求，必须先打开 X 看实际结构**，不许凭字面推断。

### 🔴 3. `runKind` 是假调度

**发生了什么**：兄弟要求「runtime 按种类调度，只知道种类不知道具体模组」。我实现成：

```ts
if (kind === "platform.edit") { ... }
else if (kind === "platform.project") { ... }
else if (kind === "platform.run") { ... }
const KIND_PACKAGES = { "platform.edit": "platform-edit", ... }  // 固定包名
```

**测试全绿**，但 C1 审核指出：「新增同 kind 高优先级实现不会被 `runKind` 执行」——**等于把注册表绕过去了**。

**根因**：我实现了「按 kind 分发」的**形式**（if 分支），没实现「按 kind 从注册表取」的**语义**。

**教训**：**「能跑通」不等于「机制对了」**。检验方法：**变异验证**——往注册表注入一个假的同 kind 模组，如果它不被执行，就说明没真按注册表。

### 🟡 4. 9 个孤儿 feature 修好后，测试立刻变红

**发生了什么**：`spawn-env` / `delete-path` 等 9 个 steps 的 feature 只在归档目录 `笔记/项目文档/changes/2026-08-../specs/`，活的 `specs/` 里没有 → **jest-cucumber 加载不到 feature，这些 steps 从来没执行过**。迁回来之后立刻红（`spawn-env` Windows DLL 错误 / `delete-path` 期望 `E_CAGE_REQUIRED` 实际空）。

**教训**：**「测试全绿」可能只是「测试没跑」**。`orphan-steps-check.mjs` 这类「测试是否真的被加载」的检查是必需的，不是可选的整洁性工作。

### 🟡 5. 迁移文件漏改引用

**发生了什么**：把 `ui-states.steps.tsx` 从 `test/` 搬到 `test/step-definitions/` 后：
- `test/ui-states.test.tsx` 还 `import "./ui-states.steps"` → 模块找不到
- `ui-states.steps.tsx` 里硬编码 `test/__snapshots__/ui-states.test.tsx.snap` → 快照找不到

**发现方式**：全绿但 `EXIT=1`，日志只有一句 `1 snapshot file obsolete`，顺着它挖出来的。

**教训**：**搬文件 = 改所有引用**（import / `loadFeature` 路径 / 快照路径 / 文档里的路径）。搬完必 `grep` 旧路径。

**已固化**？`orphan-steps-check` 查 feature 配对，但**不查引用路径** → ⬜ 待补。

### 🟡 6. 全绿但 EXIT=1

**发生了什么**：`Test Suites: 36 passed / Tests: 212 passed`，但 `yarn test` `EXIT=1`。原因：obsolete snapshot（`ui-states.test.tsx.snap` 对应的测试文件被删了）。

**教训**：**「全绿」和「退出码 0」是两件事**，必须两个都看。CI 里更明显：绿了但 job failed。

### 🟢 7. 通知误报

**发生了什么**：兄弟第三次问「为什么会给我发了通知？」。我写「复审回来**，**我按意见处理完就进 M」，判据正则只认「回来我」（中间不许标点）→ 自推语没被识别 → 判成「交付完成没说后续」→ 弹窗。

**已固化**：✅ 已改成**标记驱动**（`[NOTIFY]` / `[SILENT]`），正则降为兜底；self-test 11 条。

---

## 三、三个元模式（真正的教训）

### 模式 1：我实现「形式」，不是「语义」

假调度、包结构丢失、纯 JSON 理解偏 —— 都是「符合要求的字面，不符合要求的意图」。

**根因**：看 brief 的**字面描述**，没看**要求的对照物**和**要求的可验证后果**。

**改法**：拿到「跟 X 一样」「按种类调度」这类要求，先做两件事：
1. **打开对照物看实际结构**（X 长什么样）
2. **写出「怎么验证它对了」**（如果 X 没实现，会出现什么可观测现象）

### 模式 2：验证停在「绿了」，没到「为什么绿」

全绿 EXIT=1 / 孤儿测试没跑 / agent 自报 EXIT 0 但 import 失败 —— 都是「把测试通过当成正确」。

**改法**：**三层验证**
1. **测试真的跑了吗**（orphan 检查 / 断言计数）
2. **断言能证伪吗**（变异验证：故意改坏 → 必须红）
3. **结果可信吗**（退出码 + 自己跑一遍，不信 agent 自报）

### 模式 3：审核抓的都是「语义不符」，不是「代码错」

C1 / C1-r2 抓的 7 项里，**6 项是形式对语义错**（假调度 / protocol 不对应 / null 裸抛 / 日志断言被删 / 事件流丢失）。

**为什么审核能抓到而我不能**：**审核员看的是 brief 的语义描述，我实现时看的是代码**。

**改法**：**实现前把 brief 的语义逐句转成「可验证的判据」**，实现完逐条自检，而不是等审核。

---

## 四、已固化的机制（这轮的净收益）

| 类型 | 落点 | 防的是什么 |
|---|---|---|
| 门禁脚本 | `orphan-steps-check.mjs` | 模组测试根本没跑 |
| 门禁脚本 | `protocol-split-check.mjs` | 协议混在共享包 |
| 门禁脚本 | `module-purity-check.mjs`（3 root） | 模组里出现代码 |
| 门禁脚本 | `legacy-flow-check.mjs` | 旧流程复活 |
| 门禁脚本 | `flow-parity-check.mjs`（含 MUTATE） | 删旧实现丢行为 |
| 加载校验 | 坏 JSON / null / 未知 kind / protocol 不匹配 | 静默失效 |
| BDD 守卫 | 13 个内核场景（5 个是守卫） | 以上纪律被改回去 |
| 通知 | `[NOTIFY]` / `[SILENT]` 标记驱动 | 正则猜语气漏判/误报 |
| 标准文档 | `review-standards.md`（L1/L2/L3） | 审错对象（把 C1 用在用户游戏上） |
| 跨项目源 | `project-branches.md` | 各 skill 各抄一份项目差异 |

**共同特点**：都是**可执行判据**，不是「以后注意」。

---

## 五、还欠什么（下轮补）

| # | 欠的 | 落点 |
|---|---|---|
| 1 | **提交态校验**（M 前必须验「提交后能不能跑」） | `gts-dev-feat` / `gts-dev-fix` M 阶段 |
| 2 | **引用路径检查**（搬文件后旧路径必须 0 命中） | 可加到 `orphan-steps-check` 或新脚本 |
| 3 | **「跟 X 一样」时先看 X**（写进 brief 模板） | `gts-dev-feat` Phase B |
| 4 | **变异验证清单**（每类判据配一条变异） | `gts-test-quality` |
| 5 | GameMagic 架构纪律（模组=数据 / 协议按 kind / 内核只认 kind） | skill 或 `project-branches.md` |

---

## 六、给下轮自己的三条

1. **先看对照物，再动手**（「跟 X 一样」= 打开 X）
2. **验证要能证伪**（一条判据配一条变异，否则不算验证）
3. **提交态是另一个世界**（工作区绿 ≠ 交付绿）
