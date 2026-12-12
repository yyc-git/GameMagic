@mcp-and-agent
Feature: MCP 双通道与 agent 分发
  daemon 同时暴露 /api/rpc（UI 全能力）与 /mcp（agent 受限能力）。
  MCP 是 fail-closed 显式白名单：未列出的方法一律拒绝；
  agent 探测遵循 GM_HERMES_ENTRY → PATH → 本地安装 → <repo>/agent 的顺序，并做版本门槛。

  Background:
    Given daemon 已在临时端口启动

  # 实现补充（能力 1：mcp.ts 的 MCP 双通道）
  Scenario: MCP 与 RPC 共用原语但使用独立受限令牌
    Given 持有 MCP 受限令牌且项目内已有一个文件
    When 通过 /mcp 调用 fs_read 读取该文件
    Then MCP 调用应成功并返回文件内容
    And MCP 令牌不得通过 /api/session 换取 UI 全能力令牌

  # 实现补充（能力 7：N3b MCP TOOLS fail-closed 显式白名单，未列即不可调）
  Scenario: MCP 工具集是 fail-closed 显式白名单
    Given 持有 MCP 受限令牌
    When MCP 客户端请求 tools/list
    Then 工具列表不应包含 work_apply、state_undo、state_redo、deploy_run、game_run
    And 调用未列出的 work_apply 应返回未知 tool 错误

  # 实现补充（能力 6：N3a /api/session 恒 404，令牌只从同源 index.html 注入）
  Scenario: /api/session 恒 404 且令牌只从同源首页注入
    Given daemon 提供了同源首页
    When 用任意方法请求 /api/session 且随后 GET /
    Then /api/session 应返回状态码 404
    And 首页 HTML 应注入 window.__GM_TOKEN__ 且与 UI 令牌一致

  # 实现补充（能力 3：gm-agent 的探测顺序与版本门槛）
  Scenario: agent 探测顺序与版本门槛
    Given 一个低于最低版本的 hermes 入口
    When 调用 detectAgent 探测
    Then 应报告 available 为 false 且 needDownload 为 true
