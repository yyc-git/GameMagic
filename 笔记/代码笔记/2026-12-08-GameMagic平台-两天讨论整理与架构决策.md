# GameMagic 自动开发游戏平台 — 两天讨论整理与架构决策（2026-12-07 ~ 12-08）

> 仓：`D:\Github\GameMagic`（独立开源仓，零依赖 GTS-Play）
> 方案：`笔记/项目文档/changes/2026-12-08-v02-arch/solution.md`（1035 行，D1–D34 + 撤回 D35–D37）
> 前史方案：`GTS-Play/笔记/项目文档/changes/2026-12-06-dev-platform-local-mvp/solution.md`（25 章 / 2433 行 / D10–D86）

---

## 一、这个产品到底要做什么（一句话）

用户在**浏览器**里只做三件事：**输提示词、看过程、点运行**。平台把开发游戏的全部内部细节（流程、审核、测试、构建、部署、素材）封装起来，并且能共享数据、自动进化。

产品线：**本地版免费（开源）+ 云端版付费**。

---

## 二、架构：为什么必须有本地进程（这是最容易误解的一点）

### 硬事实（浏览器边界）
| 想干的事 | 浏览器 |
|---|---|
| 渲染界面、跑前端逻辑、Web Worker、fetch | ✅ |
| **启动一个程序**（hermes / tcb / node） | ❌ 没有任何 API |
| **写磁盘任意位置**（静默改项目文件） | ❌ File System API 只能用户手选目录、每次授权 |
| 读 `~/.teo-credentials.json`（部署凭据） | ❌ 碰不到用户目录 |

→ **所以"平台操作本地"必须有本地进程代劳**。「零安装」与「用用户本地 hermes」技术上互斥：想要零安装只能走云端版。

### 正确分工（V0.2 的核心改动）
```
浏览器（React + TS 模组）  ← 流程编排、界面、决策
      │ HTTP /api/rpc（等价 fetch 调接口）
      ▼
daemon（本地 node 进程）    ← 只做 9 类白名单动作（"手"）
      │
      ├ fs.*      限项目根内（assertWithin：拒绝对/穿越/盘符/UNC/长路径/symlink）
      ├ proc.*    白名单 node|tcb|hermes，数组参数，shell:false
      ├ state.*   snapshot/undo/redo/advance/events
      ├ work.*    副本 + diff + apply（文件级整替 + 冲突哈希）
      └ sys.*     health
```
**V0.1 的错误**：流程逻辑写在 daemon 里（`platform-modules/*/index.js` 用 `require()` 加载）。→ V0.2 把流程搬到浏览器（前端 TS 模组），daemon 只剩"手"。

### 类比（对 GTS-Play 开发者最好懂）
daemon ≈ `room-service`（前端调它的 HTTP 接口）；浏览器 ≈ `packages/frontend`。

### 双向调度（D21）
```
浏览器 ─HTTP─▶ daemon ─启动─▶ hermes
                  ▲              │
                  └────MCP───────┘   hermes 原生调 daemon 的工具（部署/快照/起服务）
```
已核实：`hermes --help` 有 `mcp` 子命令；本机 `config.yaml:118` 已有 `mcp_servers: http://127.0.0.1:8090/mcp` → hermes 是 MCP client 且支持 HTTP 形态。

---

## 三、决策全景（D1–D34，用户逐条拍板）

### 固化与边界
| ID | 结论 |
|---|---|
| D1–D6 | 三模组全改前端 TS + webpack；daemon 白名单；hermes 用 `-z` + 读 `state.db`；hermes 在副本跑出 patch；stage 词表归一化；源码全 TS（产物可 JS） |
| D7–D13 | 读库用 `node:sqlite`；apply 文件级整替；副本在项目内 `.gamemagic/work/<runId>/`（**bot 细化，非用户拍板 —— 曾被误标为 D4 已拍，已更正**）；checkpoint 上限 50 |
| D19–D20 | redo 游标模型；AI 编辑做成独立前端模组 `flow-ai-edit` |

### 用户端质量保证（这是产品命门）
| ID | 结论 |
|---|---|
| **D28** | 🔴 **判定标准不得由 AI 生成**（场景/断言/审核规则/门禁阈值/方案结构必须来自平台预置或模板，AI 只填参数）→ 口诀「AI 可改数，不可改尺子」 |
| **D29** | 回归场景三层：**能力层**（模块作者写 `specs/acceptance.feature`）/ **项目层**（`inherited/` 自动派生、只读）/ **变更层**（模板三槽：正向·边界·回归，AI 只填值）+ `spec-sanity-check` 机器校验 |
| **D26** | 用户端四道闸不可跳过（流程/测试/审核/回归）+ 失败自动回退；用户**没有**跳过测试、改门禁、让 AI 改机制这些选项 |
| **D33** | 不设"强模型"门槛；把风险转成机制（schema 校验 / 规则表 / 步骤写死） |
| D34 | 首启冒烟：跑一次最小改动验证"key+模型能跑通" |

### Agent 与交付
| ID | 结论 |
|---|---|
| **D30** | **V0.2 就内置 agent**：首启探测已装（有则复用其 key/记忆），无则按需下载 ~97MB 到 `<GameMagic>/agent/` |
| **D31** | 已有 hermes 不冲突：探测优先 + 内置用独立 `HERMES_HOME=<GameMagic>/.agent-home/` + 版本门槛检查 |
| **D32** | **绿色便携版**（`runtime/node.exe` 自带，可当通用 node 用）；**不用 Node SEA**（SEA 的 exe 不能当 node 用）；实测 ~90MB |
| **D23** | 不做 Electron（界面在用户浏览器，Electron 白带 Chromium） |
| **D24** | `AgentAdapter` 抽象；V0.2 只 Hermes，V0.3 可加 DirectAPI（云端版必需） |
| **D25** | 不做无 AI 降级档（纯模板直出不是卖点） |
| D27 | 沉淀形态只用 `AGENTS.md` + `rules/` + `scripts/` + `specs/`（跨 agent 可移植，codex/opencode 也能用） |
| ~~D35–D36~~ | ❌ **撤回**：不做模型分级路由、不做本地/免费模型适配（用户 12-08「算了」） |
| D37 | 降级保留：context 裁剪只作省 token 的常规优化 |

---

## 四、核实过的技术事实（都有实测依据，别凭印象改）

| 事实 | 数据/证据 |
|---|---|
| hermes 非交互入口 | `hermes -z PROMPT`（只输出最终文本，**不打印 session_id**，**approvals 自动绕过**） |
| hermes 无 `run` 子命令 | `hermes run --help` → `'run' is not a hermes command` |
| 会话定位方法 | `~/.hermes/state.db` 的 `sessions` 表有 **`cwd` 列**（1011 行）→ 按 `cwd=<workDir>` + baseline id 集合定位 |
| 思考过程来源 | `messages` 表（296,555 行）的 `reasoning` / `reasoning_content` / `reasoning_details` / `tool_calls` / `tool_name` |
| MCP 支持 | `hermes --help` 有 `mcp`；config 已配 `http://127.0.0.1:8090/mcp` |
| tcb | 入口 `C:\Users\one\AppData\Roaming\npm\node_modules\@cloudbase\cli\bin\tcb`（**无 .js 后缀**）；不认 `TENCENTCLOUD_SECRETID` 环境变量；**认** `tcb login -k --apiKeyId --apiKey` |
| 部署凭据 | `~/.teo-credentials.json`：`secretId`(36) + `secretKey`(32) |
| Node 体积 | `node.exe` = **89M**（v24.18.1）；`opencode.exe` = 202M |
| hermes 打包面 | 整目录 3.1G，本体仅 `hermes_cli`+`agent`+`tools`+`gateway` ≈ **97M** |
| GTS-Play mod 形态 | `mods/unit-elitegiantess-level1/`：`src/Main.ts` + `webpack.config.js` + `package.json:3` `main: ./dist/static/js/main.js` + `dependencies: unit-protocol` |

---

## 五、踩过的坑（每条都买了教训）

| # | 坑 | 教训 |
|---|---|---|
| 1 | **把自己的设计冒充用户拍板**：把「副本放 `.gamemagic/work/`」写成「D4=A（已细化）」，还反过来问用户"D13 和你的原话冲突" | 引原文，别推断；实现细节标明"bot 细化，非决策" |
| 2 | **跨仓派工三处 `$ROOT` bug**：`daw`→`oc-dispatch.sh`、`oc-dispatch.sh`→5 个校验脚本、`daw`→watchdog 全用 `$ROOT`（=工作目录）定位工具脚本 → GameMagic 目录下全 404，主会话看起来"派工失败/exit 3" | 工具脚本用 `TOOL_DIR`/`SELF_DIR`，`--dir` 才用 `$ROOT`；判据：`<工作目录>/.tmp/oc-daw-<sid>.log` 里是 `Cannot find module` 就是 watchdog 没起 |
| 3 | **PoC 假绿**：`projectId` 为空，所有越界请求被"非法项目 id"拦掉，看起来像"安全通过" | 必须有**对照组**（正常请求要成功）+ 造真实前提（真项目） |
| 4 | **两次体积估算拍脑袋**：先说"45–60MB"（实测 89MB）、先说"hermes 3.1G 打不了包"（实际本体 97M） | 涉及体积/容量先 `ls -lh` / `du -sh` 再说话 |
| 5 | **用黑话汇报**（daemon/RPC/原语/契约），用户直接回"没看懂是什么意思啊？？？？" | 对用户讲架构要用**他能懂的类比**（room-service / Jupyter / 后厨点单）+ 一个操作的完整链路走一遍 |

---

## 六、当前进度与下一步

| 轮 | 内容 | 提交 |
|---|---|---|
| 方案 | 875 → 984 → **1035 行**（§1–§11 + D1–D34） | `028c5f6` / `fd93893` / 本次 |
| 轮 1 | 后端地基：`gm-protocol` + kernel 游标/redo + daemon 原语 RPC | `8a58a8d` |
| 轮 2 | 前端模组 TS + UI + hermes 真接入 + 部署免登录 + 测试三层 | 🔄 `ses_daa6d4499ffe...` |
| 轮 3 | agent 分发（探测/下载/隔离/版本门槛）+ 绿色便携版打包 + MCP 双通道 + PatchSchema 校验 + 能力规则表 | 待派 |

**轮 1 实测证据**（bot 独立复验，非 agent 自报）：10 suites / 54 tests；越界 7 类全 `E_FS_ESCAPE`；`proc.exec` 白名单拒 powershell/绝对路径；无 Token 401 / 第三方 Origin 403；哨兵未泄露；undo/redo v1→v2→v3 往返正确 + 超额 redo 拒绝 + undo 后新操作截断 redo 栈。
