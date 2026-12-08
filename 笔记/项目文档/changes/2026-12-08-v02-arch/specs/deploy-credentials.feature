# language: zh-CN
@deploy-credentials
Feature: 免手工登录的部署凭据
  部署前先探测 tcb 登录态；未登录时按顺序读取环境变量或
  ~/.teo-credentials.json，用 tcb login -k 自动登录，并对密钥脱敏。

  Background:
    Given daemon 已在临时端口启动
    And 已定位到可执行的 tcb 入口

  Scenario: 已登录时不重复登录
    Given tcb 当前已有有效登录态
    When 调用 auth.tcb.ensure
    Then 返回 method 应为 "existing"
    And 不应调用 tcb login

  Scenario: 无登录态时读取凭据自动登录并部署成功
    Given tcb 当前无有效登录态
    And ~/.teo-credentials.json 含 secretId 36 字符与 secretKey 32 字符
    When 调用 auth.tcb.ensure
    Then 返回 ok 应为 true 且 method 为 "apikey"
    When 调用 flow-deploy 部署项目 "demo"
    Then 部署结果 ok 应为 true
    And 应返回可访问的部署 URL

  Scenario: 凭据缺失时给出可操作提示
    Given tcb 无有效登录态
    And 环境变量与 ~/.teo-credentials.json 都不存在
    When 调用 auth.tcb.ensure
    Then 返回 ok 应为 false 且 method 为 "none"
    And hint 应包含检查过的凭据路径
    And hint 应包含可用的环境变量名

  Scenario: 凭据长度不合法时给出提示
    Given ~/.teo-credentials.json 的 secretId 只有 10 字符
    When 调用 auth.tcb.ensure
    Then 返回 ok 应为 false
    And hint 应说明 secretId 长度不符合预期
    And hint 不应打印密钥的真实值

  Scenario: 环境变量优先于凭据文件
    Given 同时设置了 GM_TCB_API_KEY_ID/GM_TCB_API_KEY 与 ~/.teo-credentials.json
    When 调用 auth.tcb.ensure
    Then 应使用环境变量登录
    And 不应读取 ~/.teo-credentials.json 的 secretKey

  Scenario: 密钥不落事件与日志
    Given 使用合法凭据完成一次自动登录
    When 读取项目事件与被记录的日志
    Then 事件 payload 中不应出现 secretKey 的真实值
    And 日志中 apiKey 参数应被替换为 "***"

  Scenario: 登录失败时降级不崩溃
    Given 凭据存在但 tcb login 返回非零退出码
    When 调用 auth.tcb.ensure 后调用 flow-deploy
    Then auth 结果应为 ok false
    And 部署结果应为 ok false 且带 hint
    And daemon 进程应保持存活

  Scenario: 并发部署复用登录缓存
    Given 登录缓存仍在有效期内
    When 并发发起两次 auth.tcb.ensure
    Then 最多只应执行一次 tcb login
    And 两次调用都应返回 ok true
