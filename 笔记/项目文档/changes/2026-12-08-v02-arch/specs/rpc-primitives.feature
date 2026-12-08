# language: zh-CN
@rpc-primitives
Feature: daemon 原语与越界拒绝
  daemon 只暴露系统原语。所有 fs.* 限定在白名单根内，
  proc.* 只允许 node / tcb / hermes，且参数用数组、禁止 shell。

  Background:
    Given daemon 已在临时端口启动
    And 请求带有同源 Origin 与有效 X-GM-Token
    And 临时项目根位于 GM_PROJECTS_DIR

  Scenario: 项目根内读写成功
    Given 项目 "demo" 已存在
    When 调用 fs.write {root:"project",projectId:"demo",path:"notes/a.txt"} 写入 "hello"
    And 调用 fs.read 读取同一路径
    Then 返回内容应为 "hello"
    And 该文件应真实存在于项目根内

  Scenario: 相对路径穿越被拒绝
    Given 项目 "demo" 已存在
    When 调用 fs.read {root:"project",projectId:"demo",path:"../../etc/passwd"}
    Then 应返回错误码 E_FS_ESCAPE
    And 不应读取到项目根之外的内容

  Scenario: 绝对路径、盘符与 UNC 被拒绝
    Given 项目 "demo" 已存在
    When 分别用 "C:\\Windows\\win.ini"、"\\\\server\\share\\x"、"/etc/passwd" 调用 fs.read
    Then 三次都应返回 E_FS_ESCAPE

  Scenario: 符号链接越界被拒绝
    Given 项目 "demo" 内存在指向项目外的符号链接 link-out
    When 调用 fs.read 读取 link-out 下的文件
    Then 应返回 E_FS_ESCAPE

  Scenario: proc 白名单放行 node、tcb、hermes
    Given 需要执行本地命令
    When 分别以 cmd "node"、"tcb"、"hermes" 调用 proc.exec
    Then 三个命令都应通过白名单校验
    And 不应返回 E_SPAWN_DENIED

  Scenario: 拒绝非白名单命令与路径形式命令
    Given 需要执行本地命令
    When 以 cmd "powershell" 调用 proc.exec
    Then 应返回 E_SPAWN_DENIED
    When 以 cmd "C:\\Windows\\System32\\cmd.exe" 调用 proc.exec
    Then 应返回 E_SPAWN_DENIED

  Scenario: 数组参数不经过 shell
    Given 需要执行 node
    When 以参数 ["-e", "console.log('a&echo INJECTED')"] 调用 proc.exec
    Then 标准输出应包含 "a&echo INJECTED"
    And 不应额外创建名为 INJECTED 的文件

  Scenario: 请求体过大被拒绝
    Given 构造一个大于 1 MiB 的 JSON 请求体
    When POST /api/rpc
    Then 应返回状态码 413
    And 错误码应为 E_PAYLOAD_TOO_LARGE

  Scenario: 外源 Origin 被拒绝
    Given 请求头 Origin 为 "https://evil.example"
    When POST /api/rpc 调用 sys.health
    Then 应返回状态码 403
    And 错误码应为 E_FORBIDDEN

  Scenario: 未知方法被拒绝
    Given daemon 已启动
    When 调用 method "fs.execArbitrary"
    Then 应返回状态码 404
    And 错误码应为 E_METHOD_NOT_FOUND

  Scenario: 方法集与协议快照一致
    Given daemon 已启动
    When 调用 sys.describe
    Then 返回的 methods 应与 spec 中的 RPC 方法集完全一致
    And 不应包含任何流程业务方法
