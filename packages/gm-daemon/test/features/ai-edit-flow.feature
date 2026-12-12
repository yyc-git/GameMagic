@ai-edit-flow
Feature: hermes 副本编辑到 patch 应用
  平台把项目复制到 .gamemagic/work/<run-id>/，让用户本地 hermes 在副本里改，
  跑完按 sessions.cwd 定位会话并读取 messages，归一化为平台 stage，
  生成 diff 展示；用户点“应用”后才写回真项目。

  Background:
    Given daemon 已在临时端口启动
    And 项目 "demo" 已存在且可运行
    And GM_HERMES_ENTRY 指向可执行的 hermes

  Scenario: 创建副本时排除元数据目录
    Given 项目 "demo" 含 .gamemagic 与 node_modules
    When 调用 work.create {projectId:"demo"}
    Then 应返回唯一 runId
    And 副本目录应为 "demo/.gamemagic/work/<runId>"
    And 副本内不应包含 .gamemagic、node_modules、dist

  @live
  Scenario: hermes 真跑并按 cwd 定位会话
    Given 提交提示词 "把首页标题改成测试标题"
    When 调用 hermes.run {projectId:"demo",prompt:"..."}
    Then state.db 的 sessions 应新增一行且 cwd 等于副本绝对路径
    And messages 中至少一条 reasoning 或 reasoning_content 非空
    And 返回的 sessionId 应与该 sessions 行一致

  Scenario: 思考归一化为五个阶段
    Given messages 依次包含：读取文件、规划、写文件、运行检查、总结
    When 调用 gm-protocol 的 normalizeTrace
    Then stages 的 stage 序列应为 analyze、plan、edit、verify、done
    And 每段应带有可折叠的 raw 原文块
    And input 应保留用户提示词原文

  Scenario: 无文件变更时给出提示
    Given hermes 运行成功但未改动副本任何文件
    When 调用 work.diff
    Then files 应为空
    And 分类应为 no_changes
    And 不应进入 apply 流程

  Scenario: 超时中断并清理进程
    Given 以 timeoutMs 1 调用 hermes.run
    When hermes 进程未在超时内结束
    Then 应返回 classification "timeout"
    And 应杀掉 hermes 进程树
    And 应写入事件 ai.run.failed 且 reason 为 timeout

  Scenario: 并发两次编辑不串会话
    Given 同时发起两次 hermes.run，runId 分别为 A 与 B
    When 两次运行都结束
    Then A 的会话 cwd 应等于 A 的副本目录
    And B 的会话 cwd 应等于 B 的副本目录
    And 两次返回的 sessionId 不应相同

  Scenario: 找不到会话时分类失败
    Given hermes 退出码为 0 但 sessions 中无匹配 cwd 的记录
    When 调用 hermes.run
    Then 应返回分类 "no_session"
    And 应写入事件 ai.run.failed

  Scenario: apply 路径越界被拒绝
    Given 副本中存在映射到 "../../evil.txt" 的变更
    When 调用 work.apply 应用该路径
    Then 应返回 E_FS_ESCAPE
    And 真项目之外不应出现 evil.txt

  Scenario: apply 中途失败回滚
    Given work.diff 已生成 3 个文件的变更
    And 应用第 2 个文件时强制失败
    When 调用 work.apply
    Then 应恢复到 apply 前的快照 checkpointSeq
    And 真项目文件哈希应回到 apply 前
    And 应写入事件 ai.patch.failed

  Scenario: 应用后可运行看到效果
    Given work.diff 包含对 index.html 的修改
    When 调用 work.apply 应用全部变更
    Then 应写入事件 ai.patch.applied 且包含 checkpointSeq
    When 调用 platform.run 运行项目
    Then 预览正文应包含 AI 修改后的文本

  Scenario: 丢弃副本
    Given 存在副本目录 runId "R1"
    When 调用 work.discard {projectId:"demo",runId:"R1"}
    Then 副本目录应被删除
    And 应写入事件 ai.patch.discarded

  Scenario: 生产 apply 必须经过七道笼子
    Given work 副本已修改 index.html
    When 调用 platform.edit.apply 应用
    Then 返回的 checks 应包含第 1 到第 7 道且全部通过
    And 真项目应写入 AI 修改后的文本

  Scenario: 删除路径正常走完七道
    Given work 副本删除了 "README.md"
    When 调用 platform.edit.apply 应用
    Then 返回的 checks 应包含第 1 到第 7 道且全部通过
    And 真项目应删除该文件

  Scenario: 生产 apply 越界被第 2 道拦下
    Given work 副本同时修改了 index.html 与 evil.txt
    When 调用 platform.edit.apply 只应用 "index.html"
    Then 结果应被第 2 道拦下
    And 真项目不应出现 evil.txt

  # 实现补充（能力 5：work.apply 强制要求 cage 通过 E_CAGE_REQUIRED）
  Scenario: 直接调用 work.apply 必须带七道全绿
    Given 存在一个未经过七道笼子的副本
    When 直接调用 work.apply 且 checks 为空
    Then 应返回 E_CAGE_REQUIRED
    And 真项目文件不应发生变化

  # 实现补充（bug 修复 2026-12-09：一次 AI 改进只允许建一份副本）
  Scenario: 一次 AI 改进不重复创建副本
    Given 项目 "demo" 已存在且 hermes stub 可用
    When 调用 platform.edit 的 run 一次
    Then 不应报"副本已存在"
    And 应返回本次的 runId

  # 实现补充（bug 修复 2026-12-09：连续两次互不冲突）
  Scenario: 连续两次 AI 改进各自独立建副本
    Given 项目 "demo" 已存在且 hermes stub 可用
    When 连续调用 platform.edit 的 run 两次
    Then 两次都不应报"副本已存在"
    And 两次返回的 runId 应不同

  # 实现补充（bug 修复 2026-12-09：失败要清理副本，不留垃圾）
  Scenario: hermes 运行失败时自动清理本次副本
    Given 项目 "demo" 已存在且 hermes stub 处于失败模式
    When 调用 platform.edit 的 run 且 hermes 判断为失败
    Then 本次 runId 对应的副本目录不应残留
