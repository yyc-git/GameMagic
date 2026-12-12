@agent
Feature: Agent 分发探测

  Scenario: 缺少 agent 时报告 missing 且需要下载
    Given 一个没有安装 hermes 的环境
    When 读取 sys.health
    Then agent.source 应为 "missing"
    And agent.available 应为 false 且 needDownload 应为 true
    When 读取 sys.agentProvision
    Then 返回需要下载且带大小、URL 与提示
    And minVersion 应等于平台最低版本

  Scenario: 可用的 hermes 被报告为 system 并带版本
    Given 一个可用的 hermes 0.23.4
    When 读取 sys.health
    Then agent.available 应为 true 且 source 应为 "system"
    And agent.version 应为 "0.23.4" 且 needDownload 应为 false
    When 读取 sys.agentProvision
    Then 返回不需要下载

  Scenario: 过旧的 hermes 视为不可用
    Given 一个过旧的 hermes 0.0.1
    When 读取 sys.health
    Then agent.version 应为 "0.0.1"
    And agent.available 应为 false 且 needDownload 应为 true

  Scenario: 解压脚本使用 -File 参数数组而非 -Command
    Given 读取 gm-agent 的源码
    When 检查 zip 解压调用
    Then 源码不应包含 "-Command"
    And 源码应包含 "-File" 与 Expand-Archive 参数数组
