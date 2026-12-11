# GameMagic v0.2c 方案：平台模组分类 / 完全 JSON 化 / 资产库 / 流程步骤 / bug1+bug2

> 纯方案轮产出。本文只描述设计与实施判据，**不改任何实现文件、不跑测试、不做 git 操作**。
> 仓：`D:/Github/GameMagic`。继承事实以 brief 表格为准，本文只补本轮新定位的只读证据。
> 第 2 轮修正：模组 3 类、每模组独立 package、审核改用户侧判据、本轮不加删除项目。

---

## 0. 结论摘要（先看）

| 主题 | 落点 |
|---|---|
| 模组种类 | `platform.project` / `platform.edit` / `platform.run`（D1；模板不占种类） |
| 模组定义 | 每个模组是一个独立 package：`platform-modules/<package>/module.json`（包元信息）+ `src/module.json`（流程定义）；执行器是通用代码，不写流程分支（D2-A） |
| 资产 | 新增 `asset-lib/`，模组 JSON 只写 `assets.template = "template.GameScaffold"` 这类**资产 ID**（D2-asset） |
| 模板 | 从仓根 `templates/game-scaffold/` 迁到 `asset-lib/template/game-scaffold/`，由 `platform.project` 引用；模板**不是模组种类**（D2-template） |
| 内核调度 | 注册表扫描 `platform-modules/*/module.json`，建立 `kind → moduleId[]`；UI/内核只按 kind 调用，代码里无具体模组 id（D3） |
| 步骤 | 每个 `src/module.json` 声明 `steps[]`，每步带 `op`；通用执行器按 `op` 分派，`op` 来自固定能力表（D4） |
| 审核 | `platform.edit` 的审核是**用户侧审核**：审「是否符合用户意图 / 是否越界 / 是否可逆 / 测试是否真断言」，判据见 §5.4；**不引用 GTS-Play 的 L2 适配审判据**（D4-审核） |
| 部署 | 删除 `platform-modules/flow-deploy/` 及相关调用/测试（D5） |
| bug1 | 撤销**永不**置 `revoked`；本轮不含删除项目功能，`revoked` 只可能来自旧数据 |
| bug2 | 占位符替换发生在第一次快照之前；重建/撤销不得留下占位符状态 |

---

## 1. 目标形态

### 1.1 分层

```
platform-modules/<package>/
  module.json                        ← package 元信息（id/version/kind/entry）
  src/module.json                    ← 模组定义（steps / params / assets 引用）
asset-lib/<kind>/<asset>/asset.json  ← 资产包（含模板、模型、动作……）
packages/gm-protocol/src/platform.ts ← kind 枚举 + 定义类型（公开契约）
packages/gm-kernel/src/registry.ts   ← kind→module 注册表（纯内存）
packages/gm-daemon/src/platform-registry.ts ← 扫描 package、校验、注册、RPC 暴露
packages/gm-ui/src/mod-host.ts       ← 按 kind 取默认模组并 invoke
```

### 1.2 不变式

1. `packages/gm-*/src/` 中不出现 `flow-new-game` / `flow-ai-edit` / `flow-run-game` / `flow-deploy` 字面量；只有 `platform-modules/` 包名、测试夹具可出现。
2. 流程顺序只来自包内 `src/module.json` 的 `steps[]`；代码里不出现「project 该先做什么」的业务判断。
3. 模组 JSON 不写文件系统路径，只写资产 ID；路径解析由 daemon 的资产索引完成。
4. 一个模组 package 自包含定义与后续扩展文件；新增内容只改该 package，不改其它模组、不需要集中配置。
5. 撤销不改变项目可见性；本轮不含删除项目功能。

---

## 2. Q1：模组 JSON 的完整 schema

### 2.1 存放与命名（每个模组一个 package）

**不再使用集中式 `config/platform-modules/`。** 每个模组是一个独立 package，定义随包走：

```
platform-modules/
├── platform-project/
│   ├── module.json          ← package 元信息（id/version/kind/entry）
│   └── src/
│       └── module.json      ← 模组定义（steps / params / assets 引用）
├── platform-edit/
│   ├── module.json
│   └── src/
│       └── module.json
└── platform-run/
    ├── module.json
    └── src/
        └── module.json
```

- 本轮 3 个 package：`platform-project`（kind `platform.project`）、`platform-edit`（kind `platform.edit`）、`platform-run`（kind `platform.run`）。
- 模板**不是 package**：它是 `asset-lib/template/game-scaffold/`，由 `platform-project` 的 `assets.template` 引用。
- `module.json`（包根）等价于 `package.json`：只放包身份与入口，供注册表和构建读取。
- `src/module.json`（包内）是**模组定义唯一事实源**：流程、参数、步骤、资产引用都在这里。`src/` 本轮只有 JSON；以后要加内容（一个能力、一张图、一个脚本）就加到该 package 内，**不改其它模组，也不动集中配置**。
- 现有 `flow-*` 的 TS 执行逻辑不属于定义：收敛到共享 `packages/gm-flow-runtime`，package 只保留数据；迁移见 §7.1。

### 2.2 字段定义

#### 2.2.1 包元信息：`platform-modules/<package>/module.json`

```jsonc
{
  "name": "platform-project",            // string, 必填, 与 package 目录一致
  "id": "platform-project",              // string, 必填, ^[a-z0-9-]+$, 全局唯一
  "kind": "platform.project",            // enum, 必填, 见 §2.3
  "version": "0.3.0",                    // string, 必填, semver
  "entry": "dist/static/js/main.js",     // string, 必填, 相对 package 根；由共享 runtime 构建产出
  "protocolRange": "^0.2.0",             // string, 必填, 复用 gm-protocol.satisfiesRange
  "layer": "platform"                    // "platform" | "game", 必填
}
```

#### 2.2.2 模组定义：`platform-modules/<package>/src/module.json`

```jsonc
{
  "schemaVersion": 1,                    // number, 必填, 目前固定 1
  "label": "新建项目",                   // string, 必填, UI 展示名
  "description": "从模板实例化一个新项目", // string, 可选
  "enabled": true,                       // boolean, 默认 true
  "priority": 100,                       // number, 默认 100; 同 kind 降序取第一个 enabled
  "executor": {                          // object, 可选; 缺省用包 module.json.entry
    "exports": { "run": "run" }          // host 调用名 → 导出名；本轮统一 run
  },
  "assets": {                            // object, 可选; 值为资产 ID
    "template": "template.GameScaffold"
  },
  "params": { /* JSON Schema 子集, 见 §2.4 */ },
  "steps": [ /* 步骤数组, 见 §2.5 */ ],
  "permissions": ["fs.*", "state.*"],    // 复用现有权限网关
  "ui": {                                // 可选
    "action": true,
    "panel": null,                       // "ai" | null
    "order": 10
  }
}
```

> 身份字段（`id/kind/version`）只在包根 `module.json`，定义文件不重复；注册表先读包根，再读 `src/module.json` 合并为一个 `PlatformModuleDefinition`。

校验规则（daemon 加载时 fail-closed）：

| 规则 | 失败处理 |
|---|---|
| `kind` 不在枚举 | 跳过该 package，`sys.platformModules` 报 `invalid-kind` |
| `id` 重复 | 保留 `priority` 高的，其余 `duplicate` |
| `entry` 不存在 | 该模组 `unavailable`，不阻塞同 kind 其它实现 |
| `assets.*` 解析不到 | 该模组 `asset-missing`，不注册为默认 |
| `protocolRange` 不满足 | `incompatible`，与现有 manifest 行为一致 |
| `steps[].op` 不在能力表 | `invalid-op`，拒绝加载（防止编辑器生成未知步骤后静默跑） |

### 2.3 kind 枚举与语义

| kind | 语义 | 有执行器 | 有 E2E |
|---|---|---|---|
| `platform.project` | 创建/实例化项目 | 是 | 否（没有可交互界面） |
| `platform.edit` | 对现有项目做受控改动 | 是 | 按能力 `verify.method` |
| `platform.run` | 启动项目并返回可访问 URL | 是 | 可选冒烟 |

模板不占种类：它没有 `steps[]`、不归内核调度，只是 `asset-lib/` 的资产，由 `platform.project` 的 `assets.template` 引用。**本轮不含删除项目功能**：不新增 `platform.delete` 模组，也不新增 `deleteProject`/RPC `project.delete`；`revoked` 只可能来自旧数据，撤销侧先行修复（见 §6.1）。

### 2.4 params schema（编辑器可直接生成）

采用 JSON Schema draft-07 子集 + `x-ui` 扩展：

| 字段 | 必填 | 说明 |
|---|---|---|
| `type` | 是 | `object` / `string` / `number` / `boolean` / `array` |
| `title` / `description` | 否 | 编辑器标签/帮助 |
| `default` | 否 | 默认值 |
| `enum` | 否 | 下拉枚举 |
| `minimum` / `maximum` / `minLength` / `maxLength` / `pattern` | 否 | 数值/字符串约束 |
| `required` | 否 | 对象必填字段数组 |
| `properties` | 否 | 子字段定义，递归同结构 |
| `additionalProperties` | 否 | 本轮建议 `false`，防编辑器塞未知参数 |
| `x-ui.control` | 否 | `text` / `textarea` / `select` / `number` / `toggle` / `file` |
| `x-ui.order` | 否 | 表单顺序 |

示例：project 的参数：

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["name", "requirement"],
  "properties": {
    "name": {
      "type": "string", "title": "项目名", "minLength": 1, "maxLength": 64,
      "x-ui": { "control": "text", "order": 1 }
    },
    "requirement": {
      "type": "string", "title": "需求描述", "minLength": 1,
      "x-ui": { "control": "textarea", "order": 2 }
    },
    "verify": {
      "type": "string", "title": "校验级别", "enum": ["none", "smoke"],
      "default": "none", "x-ui": { "control": "select", "order": 3 }
    }
  }
}
```

### 2.5 steps 声明

```jsonc
{
  "id": "instantiate-template",     // string, 必填, 模组内唯一
  "title": "模板实例化",             // string, 必填
  "op": "asset.instantiate",        // string, 必填, 必须在固定 op 能力表内
  "required": true,                 // boolean, 默认 true; false 表示可跳过
  "when": { "param": "verify", "equals": "smoke" }, // 可选, 简单条件, 不引入表达式引擎
  "onError": "abort",               // "abort" | "continue" | "retry", 默认 abort
  "timeoutMs": 120000,              // 可选
  "params": {}                      // 可选, 传给 op 的静态参数
}
```

执行器规则：

- 按数组顺序执行；`when` 不满足 → 发 `step.skipped`，继续。
- `required: true` 的步骤不可被用户跳过；`required: false` 且无 `when` 时允许显式 skip。
- 任一步 `abort` → 发 `step.failed`，流程终止，返回 `{ok:false, failedStep}`。
- 步骤结果只通过事件流与返回值表达，不用异常文本猜结果。

### 2.6 三个真实样例

> 以下为「包根 `module.json` + `src/module.json`」合并后的可读视图；实际落盘时 `id/kind/version/entry` 在包根，`label/description/assets/params/steps/permissions/ui` 在 `src/module.json`。

#### A. platform.project（package `platform-project`）

```json
{
  "schemaVersion": 1,
  "id": "platform-project",
  "kind": "platform.project",
  "label": "新建项目",
  "description": "校验输入、从资产库实例化模板、检查脚手架、落盘",
  "version": "0.3.0",
  "protocolRange": "^0.2.0",
  "layer": "platform",
  "enabled": true,
  "priority": 100,
  "executor": {
    "entry": "platform-modules/platform-project/dist/static/js/main.js",
    "exports": { "run": "run" }
  },
  "assets": { "template": "template.GameScaffold" },
  "params": {
    "type": "object",
    "additionalProperties": false,
    "required": ["name", "requirement"],
    "properties": {
      "name": { "type": "string", "title": "项目名", "minLength": 1, "maxLength": 64, "x-ui": { "control": "text", "order": 1 } },
      "requirement": { "type": "string", "title": "需求描述", "minLength": 1, "x-ui": { "control": "textarea", "order": 2 } }
    }
  },
  "steps": [
    { "id": "validate-input", "title": "校验名称/描述", "op": "project.validate", "required": true },
    { "id": "instantiate-template", "title": "模板实例化（替换占位符）", "op": "asset.instantiate", "required": true, "params": { "asset": "template.GameScaffold", "replace": ["PROJECT_NAME", "REQUIREMENT"] } },
    { "id": "verify-scaffold", "title": "脚手架完整性检查", "op": "project.verifyScaffold", "required": true, "params": { "files": ["index.html", "package.json", "dist/server.js"] } },
    { "id": "commit", "title": "落盘与首个检查点", "op": "project.commit", "required": true }
  ],
  "permissions": ["fs.*", "state.*"],
  "ui": { "action": true, "panel": null, "order": 10 }
}
```

#### B. platform.edit（package `platform-edit`）

```json
{
  "schemaVersion": 1,
  "id": "platform-edit",
  "kind": "platform.edit",
  "label": "AI 改进",
  "description": "能力匹配 → 生成 patch → 静态笼子 → 预览 → 产物断言 → 适配审 → 审核（含测试代码）→ 复审回归",
  "version": "0.3.0",
  "protocolRange": "^0.2.0",
  "layer": "platform",
  "enabled": true,
  "priority": 100,
  "executor": {
    "entry": "platform-modules/platform-edit/dist/static/js/main.js",
    "exports": { "run": "run", "applyProposal": "applyProposal", "apply": "apply", "discard": "discard" }
  },
  "assets": { "capabilityRules": "rules.capability.ai-edit" },
  "params": {
    "type": "object",
    "additionalProperties": false,
    "required": ["prompt"],
    "properties": {
      "prompt": { "type": "string", "title": "改进要求", "minLength": 1, "x-ui": { "control": "textarea", "order": 1 } },
      "verify": { "type": "string", "title": "验证方式", "enum": ["static", "bdd", "e2e"], "default": "bdd", "x-ui": { "control": "select", "order": 2 } }
    }
  },
  "steps": [
    { "id": "capability-match", "title": "能力匹配", "op": "edit.matchCapability", "required": true },
    { "id": "generate-patch", "title": "生成 patch", "op": "edit.generatePatch", "required": true },
    { "id": "cage-static", "title": "静态检查（笼子七道）", "op": "cage.static", "required": true },
    { "id": "preview-start", "title": "起预览", "op": "preview.start", "required": true },
    { "id": "assert-bdd", "title": "产物断言（BDD）", "op": "assert.product", "required": true, "when": { "param": "verify", "equals": "bdd" } },
    { "id": "review-adapt", "title": "适配审（用户视角）", "op": "review.adapt", "required": true },
    { "id": "review-code", "title": "审核（diff + 测试代码）", "op": "review.code", "required": true },
    { "id": "review-regress", "title": "复审回归", "op": "review.regress", "required": true }
  ],
  "permissions": ["fs.*", "proc.*", "state.*", "work.*", "hermes.*"],
  "ui": { "action": true, "panel": "ai", "order": 20 }
}
```

#### C. platform.run（package `platform-run`）

```json
{
  "schemaVersion": 1,
  "id": "platform-run",
  "kind": "platform.run",
  "label": "运行游戏",
  "description": "启动进程、健康检查、返回 URL；可选冒烟",
  "version": "0.3.0",
  "protocolRange": "^0.2.0",
  "layer": "platform",
  "enabled": true,
  "priority": 100,
  "executor": {
    "entry": "platform-modules/platform-run/dist/static/js/main.js",
    "exports": { "run": "run" }
  },
  "params": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "port": { "type": "number", "title": "端口", "minimum": 43200, "maximum": 43209, "x-ui": { "control": "number", "order": 1 } },
      "smoke": { "type": "boolean", "title": "运行冒烟", "default": false, "x-ui": { "control": "toggle", "order": 2 } }
    }
  },
  "steps": [
    { "id": "launch", "title": "起进程", "op": "proc.launch", "required": true, "params": { "cmd": "node", "args": ["dist/server.js"], "portRange": [43200, 43209] } },
    { "id": "health", "title": "健康检查", "op": "health.check", "required": true, "timeoutMs": 10000 },
    { "id": "smoke", "title": "冒烟", "op": "verify.smoke", "required": false, "when": { "param": "smoke", "equals": true } },
    { "id": "report", "title": "返回 URL", "op": "run.report", "required": true }
  ],
  "permissions": ["proc.*", "state.*"],
  "ui": { "action": true, "panel": null, "order": 30 }
}
```

---

## 3. Q2：内核只认种类的具体机制

### 3.1 注册表位置

| 层 | 文件 | 职责 |
|---|---|---|
| 类型/枚举 | `packages/gm-protocol/src/platform.ts`（新增，index 导出） | `PlatformModuleKind`、`PlatformModuleDefinition`、`PlatformModuleStatus` |
| 纯注册表 | `packages/gm-kernel/src/registry.ts`（新增） | `register(def)`、`resolve(kind, id?)`、`list(kind?)`、`defaultOf(kind)`；无 fs、无业务词 |
| 加载器 | `packages/gm-daemon/src/platform-registry.ts`（新增） | 扫描 `platform-modules/*/module.json`，再读同包 `src/module.json`；合并、校验、注册；缓存 |
| 暴露 | `packages/gm-daemon/src/rpc.ts` 新增只读方法 `sys.platformModules` | 返回 `{kinds: {kind: [{id,label,status,params,steps,...}]}, missing:[kind]}`，不含绝对路径 |
| 使用 | `packages/gm-ui/src/mod-host.ts` | 先拉 registry，再按 `kind` 选默认 module，`invoke(moduleId, exportName, ctx)` |

为什么不放 `gm-daemon` 一处：`gm-kernel` 已有 checkpoints/state/events，注册表同样是「无业务的内存结构」；放 kernel 可被 daemon 与未来编辑器复用。I/O 严格留在 daemon。

### 3.2 加载顺序与失败处理

```
1. 读 asset-lib 索引（template/model/...），解析每个 asset.json → Map<assetId, AssetPackage>
2. 扫描 platform-modules/*/module.json（包元信息）
3. 读每个 package 的 src/module.json（定义），与包元信息合并
4. 校验 kind/params/steps.op/assets.*/entry；assets.* 必须在 Map 中找到
5. 按 kind 分组，priority 降序，enabled 过滤
6. 每 kind 取第一个为 default；其余保留为 alternate
7. 记录 missing kinds（无任何可用实现）
8. 启动不因 missing 失败；health 增加 platform: {kinds, missing}
```

调用失败：

| 场景 | 行为 |
|---|---|
| kind 无实现 | 立即返回结构化错误 `E_MODULE_KIND_UNAVAILABLE`，UI 显示「该类能力尚未安装」 |
| kind 有实现但 bundle 加载失败 | 该 module `status=error`；若为 default 且有 alternate，自动降级到 alternate |
| 指定 moduleId 不存在 | `E_MODULE_NOT_FOUND` |
| 参数不满足 params schema | `E_BAD_PARAMS`，不进入步骤执行 |

### 3.3 零硬编码判据

在仓根 PowerShell 执行：

```powershell
Select-String -Path packages\gm-daemon\src\*.ts,packages\gm-ui\src\*.ts,packages\gm-ui\src\*.tsx,packages\gm-kernel\src\*.ts,packages\gm-protocol\src\*.ts -Pattern 'flow-(ai-edit|new-game|run-game|deploy)'
```

判定：**输出为空**（`Select-String` 无匹配）。允许出现字面量的地方：`platform-modules/*/` 包名、`scripts/verify-*.ts`、测试夹具。

---

## 4. Q3：asset-lib 目录结构与引用解析

### 4.1 目录

```
asset-lib/
  index.json                         # 生成物/缓存，可选；真相在各自 asset.json
  template/
    game-scaffold/
      asset.json
      files/                         # 即原 templates/game-scaffold 全部内容
        index.html
        package.json
        README.md
        src/server.ts
        dist/server.js
        game-modules/game-ui-home/module.json
  rules/
    capability/
      ai-edit/
        asset.json                   # kind: rules, id: rules.capability.ai-edit
        capability-rules.json        # 从 platform-modules/platform-edit 迁入
  # 未来对齐 GTS-Play：particle/ prop/ unit-action/ unit-feature/ unit-model/
```

`asset.json` 示例（template）：

```json
{
  "schemaVersion": 1,
  "id": "template.GameScaffold",
  "kind": "template",
  "version": "0.3.0",
  "label": "GameMagic 游戏脚手架",
  "entry": "files",
  "placeholders": ["PROJECT_NAME", "REQUIREMENT"],
  "checks": ["index.html", "package.json", "dist/server.js"]
}
```

`asset.json` 示例（rules）：

```json
{
  "schemaVersion": 1,
  "id": "rules.capability.ai-edit",
  "kind": "rules",
  "version": "0.3.0",
  "entry": "capability-rules.json"
}
```

资产 ID 语法：`<kind>.<PascalCaseId>`，kind 为小写目录名。解析器只按 `asset.json.id` 建索引，**不靠目录名猜 ID**。

### 4.2 引用格式与解析

- 模组 JSON：`"assets": { "template": "template.GameScaffold" }`
- 解析：`assetId.split(".")` 第一段必须是已注册 kind；在 `Map<assetId, {dir, entry, meta}>` 中查；结果路径 = `asset-lib/<kind>/<package-dir>/<entry>`。
- RPC 引用：扩展 `PathRef`：

```ts
type PathRef =
  | { root: "project"; projectId: string; path: string }
  | { root: "asset"; assetId: string; path: string }   // 新增
  | { root: "template"; path: string }                 // 过渡保留
  | { root: "work" | "projects"; ... };
```

`resolveRef` 对 `root:"asset"` 的规则与 `template` 一致：**只读**，解析后 `assertWithin(assetDir, path)`；写操作返回 `E_FORBIDDEN`。`template` root 过渡期映射到 `assets.template` 指向的目录，默认 `template.GameScaffold`。

`platform.project` 的 `asset.instantiate` op 调用 `fs.copy({from:{root:"asset",assetId:"template.GameScaffold",path:"."}, to:{root:"project",...}, exclude:[".gamemagic","node_modules"]})`。

### 4.3 迁移 `templates/` → `asset-lib/template/`

| 旧 | 新 |
|---|---|
| `templates/game-scaffold/*` | `asset-lib/template/game-scaffold/files/*` |
| `scripts/build-templates.ts` 读 `templates/game-scaffold/src/server.ts` | 读 `asset-lib/template/game-scaffold/files/src/server.ts` |
| 产物 `templates/game-scaffold/dist/server.js` | `asset-lib/template/game-scaffold/files/dist/server.js` |
| `config.templateDir()` | 过渡期返回解析后的 template 资产目录；最终由 `root:"asset"` 取代 |

`build-templates.ts` 只改两个路径常量；根 `package.json` 仍可保留 `build:templates` 脚本名，避免调用方改动。迁移完成后删除 `templates/` 目录（本轮不删，方案实施阶段删）。

---

## 5. Q4：三个 flow 的步骤实现方式

### 5.1 通用执行器

- **谁执行**：bundle 内只有通用 `run(ctx)`；它从 `ctx.module.steps`（host 注入的当前模组定义）取步骤，按 `op` 查固定能力表 `OPS`。`OPS` 放在共享包 `packages/gm-flow-runtime`（新增，纯 TS），三个 bundle 复用同一份。
- **JSON 与代码边界**：流程顺序/条件/参数 → `src/module.json`；每个 `op` 的实现 → 代码能力表。加新流程 = 加一个 package 的 JSON，不改执行器；加新能力 = 加一个 op。
- **失败表达**：每步发 `step.started` / `step.done` / `step.skipped` / `step.failed`（payload 含 `stepId/op/code/message`）。`abort` 后返回 `{ok:false, failedStep, error}`；不再用异常 message 让上层猜。
- **能否跳过**：`required:false` + 无冲突才可跳过；`when` 不满足自动 `skipped`。UI 不提供跳过 `required:true` 的按钮。

### 5.2 platform.project

| 步骤 | 执行者 | op | 失败表达 | 可跳过 |
|---|---|---|---|---|
| 校验名称/描述 | 执行器 + params schema | `project.validate` | `E_BAD_PARAMS` / `step.failed` | 否 |
| 模板实例化（替换占位符） | daemon（fs.copy + 字符串替换） | `asset.instantiate` | `E_ASSET_NOT_FOUND` / `E_ASSET_CORRUPT` | 否 |
| 脚手架完整性检查 | daemon | `project.verifyScaffold` | `E_SCAFFOLD_INCOMPLETE` | 否 |
| 落盘 + 首个检查点 | daemon | `project.commit` | `E_CONFLICT` / `E_FS_*` | 否 |

无 E2E：新建后没有可交互界面，本轮不引入。

### 5.3 platform.edit

步骤（严格按 D4 锁定顺序）：

| # | 步骤 | 执行者 | op | 说明 |
|---|---|---|---|---|
| 1 | 能力匹配 | bundle | `edit.matchCapability` | 读 `assets.capabilityRules`，命中能力清单，否则 `E_CAPABILITY_UNMATCHED` |
| 2 | 生成 patch | bundle | `edit.generatePatch` | 在 work 副本生成 patch，不写真项目 |
| 3 | 静态检查（笼子七道） | daemon `cage.ts` | `cage.static` | 现有 7 gate；失败 `cage.blocked` + `step.failed` |
| 4 | 起预览 | daemon proc（临时端口） | `preview.start` | 预览启动失败即中止 |
| 5 | 产物断言（BDD） | 测试运行器 | `assert.product` | 能力声明 `verify.method` 决定是否跑；`when` 控制 |
| 6 | 适配审（用户视角） | 审核器 | `review.adapt` | 用户意图 / 未越界 / 可逆；见 §5.4 |
| 7 | 审核（含测试代码） | 独立审核会话 | `review.code` | diff + 测试代码；见 §5.4 |
| 8 | 复审回归 | 测试运行器 | `review.regress` | 审核后重跑断言，报告以最后一次为准 |

「审核对象」定义：

| 对象 | 是否审 | 说明 |
|---|---|---|
| 本次改动的用户可见结果 | **是** | 与用户那句需求是否同一件事（A1） |
| 本次改动 diff（源码） | **是** | 除目标外是否动了别处（A2）；是否可撤销（A3） |
| 本次改动的测试代码（`*.feature` + `*.steps.ts`） | **是** | 是否真断言目标行为，非假绿/弱断言（A4） |
| 平台模板/能力规则本身 | 否 | 本轮只审用户侧改动；若命中平台代码，走平台自己的 L3 流程，不在本 flow 内 |

失败处理：

- `review.adapt` 失败：不 apply；保留 work 副本；按 A1/A2/A3 分别返回 `E_REVIEW_INTENT_MISMATCH` / `E_REVIEW_OUT_OF_SCOPE` / `E_REVIEW_NOT_REVERSIBLE`，发 `review.failed {stage:"adapt", reason}`；返回 `{ok:false, failedStep:"review-adapt"}`。
- `review.code` 失败：同上，`stage:"code"`；如果 diff 改了行为但**没有改测试**，判 `E_REVIEW_TEST_MISSING`；如果测试被弱化（删断言/放宽超时/加 skip）判 `E_REVIEW_TEST_WEAKENED`。
- `review.regress` 失败：不 apply；若已 apply（历史路径），用 `pre-ai-apply` 检查点回滚。
- 所有失败都**不改真项目**：因为 apply 在审核通过之后（本轮顺序），失败时真实项目从未被写。

### 5.4 平台流程审核判据（User-Side Review）

> 这是**用户侧审核**，不是 GTS-Play 的开发者侧审核。GTS-Play 审「我写的平台代码实现对不对」；这里审「用户这次改动对不对」。判据条目重新定义，不照抄 `review-standards.md` 的 L2 表。

| # | 判据 | 具体检查 | 失败后果 |
|---|---|---|---|
| A1 | **用户意图一致** | 改完后页面上呈现的，与用户那句需求要的是同一件事；不能答非所问、不能多送需求外内容 | 报 `E_REVIEW_INTENT_MISMATCH`「改动与你的需求不一致」并要求用户确认；不自动应用 |
| A2 | **未越界** | 除目标元素外，用户游戏里其它内容**一处未变**；对比改动前后渲染快照 | 回退；报 `E_REVIEW_OUT_OF_SCOPE`「这个改动动了别的东西」 |
| A3 | **可逆** | 用户能撤销回改动前状态；撤销后不残留占位符、坏状态、半成品 | 拒绝应用；报 `E_REVIEW_NOT_REVERSIBLE` |
| A4 | **测试代码也要审**（用户明确要求） | 改动涉及的测试是否**真断言**了目标行为；非弱断言、非 `expect(true)`、非假绿；测试改动与源码改动对应 | 报 `E_REVIEW_TEST_MISSING` / `E_REVIEW_TEST_WEAKENED`「测试没有验证你真正想要的」；不应用 |

与 GTS-Play 审核的边界：

| 维度 | GTS-Play 审核 | 本 flow 的 User-Side Review |
|---|---|---|
| 立场 | 开发者：我写的代码对不对 | 用户：我这次的改动对不对 |
| 对象 | AI 现写的平台代码 | 用户游戏里的一次改动（平台模板生成） |
| 重点 | 实现正确性 / 同类残留 / 是否放宽判据 / 绕过门禁 | 用户意图 / 未越界 / 可逆 / 测试是否真断言 |
| 判据来源 | `review-standards.md`、`test-standards.md` | 本节 A1–A4；**不直接引用**上述文件条目 |
| 可借鉴的手法 | — | 「审测试代码」「查假绿/弱断言」「看 diff 而非只看全绿」这些**方法**可以借鉴，但条目必须按用户视角重新定义 |

> `test-standards.md` 只作为**方法参考**（如何识别弱断言/假绿），不作为本 flow 的判据条目来源；A4 的判定标准以「是否验证用户目标行为」为准。

### 5.5 platform.run

| 步骤 | 执行者 | op | 失败表达 | 可跳过 |
|---|---|---|---|---|
| 起进程 | daemon `proc.spawn` | `proc.launch` | `E_SPAWN_DENIED` / 端口占用重试 | 否 |
| 健康检查 | daemon fetch | `health.check` | 重试后 `E_NOT_READY` | 否 |
| 冒烟 | 测试运行器 | `verify.smoke` | `E_SMOKE_FAILED` | 是（`smoke=false` 时 skipped） |
| 返回 URL | 执行器 | `run.report` | — | 否 |

---

## 6. Q5：bug1 与 bug2

### 6.1 bug1：撤销导致项目被弃

现状（两处，必须同改）：

- `packages/gm-daemon/src/rpc.ts:336-362`：`stateUndo()` 在 `next.cursor === 0` 时写 `config.revoked = true` 并发 `project.revoked`（355-360）。
- `packages/gm-daemon/src/core.ts:351-391`：`undoProject()` 用 `checkpoints.pop()`，`length === 0` 时同样置 `revoked`（379-382）。

根因：把「撤销到基线」误当「删除项目」。撤销是**游标回退**，删除是**生命周期终结**，两者混用。

正确状态机（本轮）：

| 当前 | 事件 | 目标 | 副作用 |
|---|---|---|---|
| active | undo(cursor>0) | active | restore `checkpoints[cursor-1]`，cursor--；项目仍可见 |
| active | undo(cursor=0) | active | `E_CONFLICT: nothing to undo`；**不置 revoked** |
| active | redo(cursor<last) | active | restore `checkpoints[cursor+1]`，cursor++ |
| active | redo(cursor=last) | active | `E_CONFLICT: nothing to redo` |
| revoked（旧数据） | run/edit | revoked | `E_PROJECT_REVOKED` |
| revoked（旧数据） | 同名重建（显式） | active | 清空旧 task/checkpoints/archive 后完整重建；新 config 不含 revoked |

实现要点：

1. `rpc.stateUndo` 删除 355-360 整段；`stateRedo` 删除「自动清 revoked」逻辑（382-388）。
2. `core.undoProject` 改为委托 kernel `undo(store, task)`（`packages/gm-kernel/src/state.ts:60-68` 已有正确语义），不再 `pop()`。返回的 `TaskState` 不含 revoked。
3. **本轮不含删除项目功能**：不新增 `deleteProject`、不新增 RPC `project.delete`、不新增 `platform.delete` 模组。`revoked` 只可能由旧数据带来；撤销侧先修，保证不再产生新的 revoked。
4. 测试更新：`packages/gm-kernel/test/state.steps.ts:282-311` 的「撤销到基线触发项目撤销且仍可重做」按旧行为断言，必须改成「撤销到基线不撤销项目」；`specs/create-project.feature:9-10` 与 `create-project.steps.ts:47-54` 的「index.html 回退为占位符 / 项目不在列表」同步改。

### 6.2 bug2：重建后显示占位符（只读定位）

证据链：

| # | 事实 | file:line |
|---|---|---|
| 1 | `init` 快照在**替换占位符之前**创建 | `platform-modules/flow-new-game/src/index.ts:97-104` |
| 2 | `undo` 恢复的是 `checkpoints[cursor-1]` | `packages/gm-daemon/src/rpc.ts:346-348` + `packages/gm-kernel/src/state.ts:60-68` |
| 3 | 因此一次撤销就回到「已复制模板、未替换」的原始 `index.html` | 模板占位符：`templates/game-scaffold/index.html:5,19` |
| 4 | 同一项目在撤销后被 `revoked` 隐藏（bug1），用户以为「项目被删除」 | `rpc.ts:355-360` |
| 5 | 用同名重建时，v02 UI 走模块（会替换），但 v01/core 路径在同名目录仍存在时**直接抛「项目已存在」**，创建未执行，界面仍指向旧项目 | `packages/gm-daemon/src/core.ts:325-328` |
| 6 | 旧项目的 `init` 检查点仍是占位符内容；`run` 直接服务 `index.html`，于是显示两个占位符 | `platform-modules/flow-run-game/src/index.ts:32-44` + 模板 `server.ts` 静态服务 |
| 7 | 旁证：v01 创建只替换 `{{REQUIREMENT}}`，从不替换 `{{PROJECT_NAME}}` | `packages/gm-daemon/legacy/flows.ts:90` |

结论：**根因是快照顺序**（占位符替换后置于 `init` 快照之后）**叠加废止语义**（撤销把项目隐藏，重建被同名守卫挡住/界面仍指向旧项目）。不是替换函数写法错；替换函数本身在 `flow-new-game/src/index.ts:52-74` 同时处理 `PROJECT_NAME` 与 `REQUIREMENT`。

修法（实施轮，不改本轮）：

1. **顺序**：复制模板 → 替换两个占位符 → 完整性检查 → **第一次快照** → 写 `.gamemagic` → 完成。这样任何撤销目标都不会含占位符。
2. **创建幂等/重置**：同名重建时，若 `config.revoked === true`（旧数据），先清空项目业务文件与旧 `task.json`/`checkpoints`/`checkpoints-archive`，再实例化；不允许同名旧目录静默复用。
3. **补齐 v01**：`legacy/flows.ts:90` 同时替换 `PROJECT_NAME`（若仍保留 v01 过渡）。
4. **UI 清理**：撤销不再隐藏项目；若加载到旧 revoked 项目，清空 `selectedId`/`runUrl`，避免继续展示旧项目。
5. **回归断言**：新建后 `index.html` 不含任一占位符；撤销到基线后仍不含；同名重建后仍不含。

---

## 7. Q6：迁移与兼容

### 7.1 现有 `platform-modules/flow-*/` → `platform-*` package

策略：**改名 + 重组为数据 package**。执行轮用文件移动（bot 统一提交，本轮不做 git 操作）：

| 现状 | 目标 |
|---|---|
| `platform-modules/flow-new-game/` | 改名 `platform-modules/platform-project/`；包根 `module.json` 写 `id/version/kind/entry`；定义移到 `src/module.json`；TS 执行逻辑移入共享 `packages/gm-flow-runtime` |
| `platform-modules/flow-ai-edit/` | 改名 `platform-modules/platform-edit/`；同上；`capability-rules.json` 迁到 `asset-lib/rules/capability/ai-edit/` |
| `platform-modules/flow-run-game/` | 改名 `platform-modules/platform-run/`；同上 |
| `platform-modules/flow-deploy/` | **整个目录删除** |
| 旧 `config/platform-modules/` | **不存在/删除**；定义只在各 package 内 |

新 package 结构：

```
platform-modules/platform-project/
├── module.json          # { name,id,kind,version,entry,protocolRange,layer }
└── src/
    └── module.json      # { label,description,assets,params,steps,permissions,ui }
```

「便于以后增加内容」的理由：package 是自包含边界。以后要加一个能力说明、一张图、一个校验脚本，直接放进对应 package（如 `platform-modules/platform-edit/src/...`），**不需要改其它模组，也不需要维护一个集中式配置文件**；注册表只扫描 `platform-modules/*/module.json`，新 package 放下即被发现。

`src/index.ts` / `webpack.config.ts` / 包级 `package.json` 不再属于模组数据包；执行逻辑由 `packages/gm-flow-runtime` 统一提供。旧的 `module.json` 若仍被 `/api/mods` 使用，保留为包根元信息并同步新 `kind`。

### 7.2 `flow-deploy` 删除后的调用链

必须同批处理的引用（实施轮）：

| 位置 | 现状 | 处理 |
|---|---|---|
| `packages/gm-daemon/src/core.ts:344-349` | `shipProject()` 调 `invokeLegacyModule("ship", ...)` | 删除函数或改为返回 `E_CAPABILITY_UNAVAILABLE`；`invokeLegacyModule` 的 `ship` 分支一并删 |
| `packages/gm-daemon/src/core.ts:271-273` | `invokeLegacyModule` 的 ship 分支 | 删除 |
| `packages/gm-daemon/src/core.ts:277-282` + `legacy/flows.ts:241-243` | `flowRoute("ship")` | 删除或恒返回 null |
| `packages/gm-daemon/src/server.ts:4-17,216+` | 导入/使用 `shipProject`、legacy REST deploy 路由 | 删除 deploy 路由与导入 |
| `packages/gm-ui/src/App.tsx:311-337` | `deployProject()` 调用 `"flow-deploy"` | 删除函数与按钮（`components.tsx` 的 onDeploy） |
| `packages/gm-daemon/test/security.steps.ts:9,201` | 直接 import `flow-deploy/src/index` | 删除该用例或改用通用安全用例 |
| `scripts/verify-skeleton.ts:29-31` | 断言 flow-deploy 文件存在 | 从清单删除 |
| `scripts/verify-e2e.ts` | 可能断言 deploy | grep 后删除对应断言 |
| `packages/gm-daemon/legacy/flows.ts:181-239` | `ship()` 仍被 `invokeLegacyModule` 间接使用 | 随 `invokeLegacyModule("ship")` 删除；`routeFor` 同步 |

编译风险：`packages/gm-daemon/test/security.steps.ts` 与任何 `platform-modules/flow-deploy` 的 import 是**测试编译**错误源；`core.ts` 的 `shipProject` 若只被 `server.ts` 使用，删除时一起删。建议实施轮先做一次全局 `Select-String -Pattern "flow-deploy|shipProject|invokeLegacyModule\(\"ship\""`。

---

## 8. 影响面表

| 本次改动 | 触及的既有共享系统 | 该系统一条可跑断言 |
|---|---|---|
| 模组定义改为 package + `src/module.json` | `packages/gm-daemon/src/core.ts` 的模组加载；`listMods`/`invokeLegacyModule` | `yarn test` 的 `module-loading` suite（3 个平台 package 可加载） |
| 模组 kind 拆分 | `packages/gm-protocol` 的 `ModuleManifest` / `mod.ts` | `packages/gm-protocol/test/*.test.ts` 的 manifest 校验用例 |
| 注册表 `kind→moduleId` | `packages/gm-kernel`（新增 registry）、`gm-daemon/rpc.ts` | 新增 `sys.platformModules` 的 BDD：3 kind 均可解析；缺失 kind 返回 `E_MODULE_KIND_UNAVAILABLE` |
| 模板移入 asset-lib | `scripts/build-templates.ts` + `templates/` 使用方 + `config.templateDir()` | `yarn build:templates` 后 `asset-lib/template/game-scaffold/files/dist/server.js` 存在 |
| 资产引用解析 | `packages/gm-daemon/src/paths.ts` 的 `PathRef` / `resolveRef` | `fs.copy {from:{root:"asset",assetId:"template.GameScaffold"}}` 成功；写 asset 返回 `E_FORBIDDEN` |
| 模板不再是模组种类 | 注册表 kind 枚举、UI 模组列表 | 注册表中只有 3 个平台 kind；模板只以资产形式存在 |
| flow-deploy 删除 | `core.ts:344 shipProject()`、`server.ts`、UI、测试 | `yarn typecheck` 无 `flow-deploy`/`shipProject` 引用 |
| flow 步骤 JSON 化 | `platform-modules/*/src/module.json`、`gm-ui/mod-host.ts` | `step.started/done/failed` 事件序列断言；缺 `op` 拒绝加载 |
| 审核改为用户侧判据 | `platform-edit` 的 `review.adapt` / `review.code` | A1–A4 用例：越界/不可逆/弱断言分别被拒；`E_REVIEW_TEST_MISSING` 生效 |
| bug1 修 revoked 语义 | `core.ts undoProject` / `rpc.ts stateUndo/stateRedo` / `checkpoints.ts` | `checkpoint`/`undo` 用例：撤销到基线后 `revoked !== true` 且项目仍在列表 |
| bug2 占位符替换 | 项目创建链路 + `templates/game-scaffold/` → asset-lib | `new-project-index` 用例：重建后 `index.html` 不含 `{{PROJECT_NAME}}`/`{{REQUIREMENT}}` |

---

## 9. 实施顺序（建议，下一轮才动代码）

| 阶段 | 内容 | 退出判据 |
|---|---|---|
| P1 | `gm-protocol` kind/类型；`gm-kernel` registry；daemon 扫描 package + `sys.platformModules` | 注册表 BDD 绿；零硬编码 grep 为空 |
| P2 | asset-lib 落地（template + rules），`build-templates.ts` 路径迁移，`PathRef.root="asset"` | `yarn build:templates` 产物存在；asset 引用可用 |
| P3 | 3 个 package（根 `module.json` + `src/module.json`）+ 通用 `gm-flow-runtime` | JSON 校验/未知 op/缺失 kind 用例绿 |
| P4 | project/edit/run 步骤 op 落地；edit 接入用户侧审核 A1–A4 | 每个 kind 的 feature 全绿；审核失败不改真项目 |
| P5 | 删除 flow-deploy 全链路 | `yarn typecheck` + 全局引用 grep 为空 |
| P6 | bug1 + bug2 修复与既有用例改写 | undo/revoked/重建占位符用例绿 |
| P7 | 文档/验证脚本更新 | `scripts/verify-skeleton.ts`、`verify-e2e.ts` 同步 |

回退：P2 的 asset-lib 迁移可用 `asset-lib/template/game-scaffold` 与旧 `templates/` 并存的过渡期回退；P5 删除前先保留 git 历史（bot 统一提交）。

---

## 10. 风险与边界

| 风险 | 缓解 |
|---|---|
| 全 JSON 化后执行器变成「解释器」，op 能力表无限膨胀 | op 表按 kind 分组，新增 op 必须带 BDD；JSON 校验拒绝未知 op |
| 资产 ID 解析靠目录名猜 | 只用 `asset.json.id`，目录名仅用于定位文件 |
| 同 kind 多实现导致选择不确定 | `priority` + 稳定排序；UI 展示可切换项，默认取最高 |
| 审核判据混用平台开发者标准 | 本轮明确 A1–A4 为用户侧；GTS-Play 条目只作方法参考，不复制判据 |
| 删除 flow-deploy 漏引用 | 以 `yarn typecheck` 为退出判据 + 全局 grep |
| bug2 只在 v01 复现 | 方案同时修 v01 的 `PROJECT_NAME` 与 v02 快照顺序，双路径覆盖 |

**本轮非目标**：不实现代码、不跑测试、不执行 git；**不含删除项目功能**（不加 `deleteProject`/`project.delete`/`platform.delete`）；不引入在线编辑器 UI；不改 GTS-Play 任何仓。

---

## 11. 验收清单

- [ ] `platform-modules/platform-{project,edit,run}/` 三个 package 各有根 `module.json` 与 `src/module.json`。
- [ ] 注册表只识别 3 个平台 kind；模板只通过 `asset-lib/template/game-scaffold/` 被引用。
- [ ] `packages/gm-*/src/` 零具体模组 id（§3.3 grep 为空）。
- [ ] `asset-lib/template/game-scaffold/asset.json` 存在，`assets.template` 可解析并实例化。
- [ ] 三个 flow 的步骤与 D4 表一致；edit 审核按 A1–A4 用户侧判据执行，且审测试代码。
- [ ] `flow-deploy` 目录与全部引用删除，typecheck 通过。
- [ ] bug1：undo 不置 revoked；项目仍在列表；redo 可回来；本轮没有删除项目入口。
- [ ] bug2：新建/撤销到基线/同名重建后，`index.html` 均不含两个占位符。
- [ ] `specs/*.feature` 无 `expected-state/` 目录。
