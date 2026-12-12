@rpc-security
Feature: RPC 认证与生成守卫

  Scenario: 认证失败与外源 Origin 被拒绝
    Given daemon 已在临时端口启动
    When 不带 token 调用 sys.health
    Then 无 token 应返回 401 E_UNAUTHORIZED
    When 使用错误 token 调用 sys.health
    Then 错误 token 应返回 401 E_UNAUTHORIZED
    When 使用外源 Origin 调用 sys.health
    Then 外源 Origin 应返回 403 E_FORBIDDEN
    When 使用 evil Host 与 Origin 发起请求
    Then evil Host 应返回 403

  Scenario: 路径穿越被拒绝
    Given daemon 已在临时端口启动
    When 用 5 种越界路径调用 fs.read
    Then 每次都应返回 E_FS_ESCAPE

  Scenario: 进程白名单拒绝危险命令与参数
    Given daemon 已在临时端口启动
    When 用 powershell 与绝对路径 cmd 调用 proc.exec
    Then powershell 应返回 E_SPAWN_DENIED
    When 用 node 内联求值参数调用 proc.exec
    Then 内联求值应返回 E_SPAWN_DENIED
    When 用 node 预加载参数调用 proc.exec
    Then 预加载应返回 E_SPAWN_DENIED
    When 用 node 非脚本扩展名调用 proc.exec
    Then 非脚本扩展名应返回 E_SPAWN_DENIED
    When 用 node --run 调用 proc.exec
    Then --run 应返回 E_SPAWN_DENIED

  Scenario: 子进程环境不继承凭据与危险 Node 变量
    Given daemon 已在临时端口启动
    When 设置凭据变量后运行打印 env 的脚本
    Then 输出不应包含凭据
    When 显式传入 NODE_OPTIONS 与 NODE_PATH 运行脚本
    Then 子进程应看到二者为空

  Scenario: MCP token 与 UI token 的写权限差异
    Given daemon 已在临时端口启动
    When MCP token 通过 /api/rpc 写真实项目
    Then MCP 写真实项目应返回 E_FORBIDDEN
    When UI token 写真实项目
    Then UI 写真实项目应成功
    When MCP token 调用 proc.exec
    Then MCP proc.exec 应返回 E_FORBIDDEN
    When UI token 创建 work 副本后 MCP token 写 work 根
    Then MCP 写 work 根应成功

  Scenario: MCP token 被拒绝所有真实状态/生成/提权写入
    Given daemon 已在临时端口启动
    When MCP token 调用一组敏感方法
    Then 每个方法都应返回 E_FORBIDDEN

  Scenario: MCP token 保留 work/只读能力（含 cageApply）
    Given daemon 已在临时端口启动
    When 准备 index.html、hello.txt 与两个 work 副本
    And MCP token 调用一组允许方法
    Then 每个方法都应成功

  Scenario: 请求体校验
    Given daemon 已在临时端口启动
    When fs.write 传入非字符串 content
    Then 非字符串 content 应返回 E_BAD_REQUEST
    When fs.copy 传入字符串 from
    Then 字符串 from 应返回 E_BAD_REQUEST
    When state.restore 传入非数字 seq
    Then 非数字 seq 应返回 E_BAD_REQUEST

  Scenario: session/token 端点与源码门禁
    Given daemon 已在临时端口启动
    When MCP token 请求 /api/session
    Then /api/session 应返回 404 且不泄露 UI token
    When 任意方法请求 /api/session
    Then 任意方法 /api/session 应返回 404
    When 请求首页
    Then 页面应携带 UI token 且可用于 RPC
    When 不带 token 请求 /api/stream
    Then /api/stream 应返回 401
    And daemon 源码不应包含 shell:true
