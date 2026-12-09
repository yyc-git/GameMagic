@mcp
Feature: MCP streamable HTTP

  Scenario: 初始化 / 列出工具 / 调用 fs_read 与越界拒绝
    Given daemon 已在临时端口启动并带 MCP token
    When POST /mcp initialize
    Then 返回 serverInfo.name "gamemagic" 且具备 tools 能力
    When POST /mcp tools/list
    Then 应暴露 fs_* 与 work_* 工具且不含危险工具
    When 通过 RPC 写入 notes/a.txt 内容 "hello"
    And 通过 MCP tools/call fs_read 读取同一路径
    Then 返回内容应为 "hello"
    When 通过 MCP tools/call fs_read 读取 "../../etc/passwd"
    Then 应返回 E_FS_ESCAPE
    When 通过 MCP tools/call fs_write 写真实项目根
    Then 应返回 E_FORBIDDEN 且真实项目无 pwn.txt
    When 通过 MCP tools/call work_apply
    Then 应返回 JSON-RPC 错误 -32602

  Scenario: 缺少 token 被拒绝
    Given daemon 已在临时端口启动
    When 不带 token POST /mcp tools/list
    Then 应返回 401
