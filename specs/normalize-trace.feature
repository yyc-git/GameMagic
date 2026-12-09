@normalize-trace
Feature: trace 归一化

  Scenario: 完整运行映射为 analyze→plan→edit→verify→done
    Given 一组包含用户提示、读取、规划、写入、运行与总结的消息
    When 调用 normalizeTrace
    Then 阶段序列应为 analyze、plan、edit、verify、done
    And input 应有 1 条且包含 "测试标题"

  Scenario: 用户提示保留在 input 且不进入阶段
    Given 只有一条用户消息 "只改标题"
    When 调用 normalizeTrace
    Then 阶段应为空
    And input 应有 1 条且 role 为 user

  Scenario: 观察类工具映射为 analyze 且高置信
    Given 一条使用 grep 工具的消息
    When 调用 normalizeTrace
    Then 阶段应为 1 段且 stage 为 analyze
    And 置信度应为 high

  Scenario: 未知工具回退为 analyze 且低置信并保留原文
    Given 一条使用 teleport 工具的消息
    When 调用 normalizeTrace
    Then stage 应为 analyze
    And 置信度应为 low
    And raw 应非空

  Scenario: 编辑后的推理映射为 verify
    Given 先写入再推理的消息序列
    When 调用 normalizeTrace
    Then 阶段序列应为 edit、verify

  Scenario: 连续同阶段消息合并为一段
    Given 连续两条读取类工具消息
    When 调用 normalizeTrace
    Then 阶段应为 1 段且 messageIds 有 2 个

  Scenario: 空输入得到空 trace
    Given 空消息数组
    When 调用 normalizeTrace
    Then 阶段与 input 都应为空
    And truncated 应为 false

  Scenario: 源码不包含 fs/http/DOM 导入
    Given gm-protocol 的 src 目录
    When 扫描所有 .ts 文件
    Then 不应出现 fs/http 导入或 document/window 引用
