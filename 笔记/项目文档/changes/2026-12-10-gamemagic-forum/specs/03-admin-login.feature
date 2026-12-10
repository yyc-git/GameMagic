@admin-login
Feature: admin 单账号登录与关闭注册
  D2=B：论坛关闭注册入口，只有 admin 能登录。
  D7：口令不落明文，登录时用构建期注入的 PBKDF2 盐与哈希做前端比对；
      登录成功后首次 upsert gm_forum_users 的 admin（role=admin）。

  Background:
    Given 构建期已注入 admin 的 saltHex、hashHex 与 iterations（测试用固定值）
    And 本地集合 gm_forum_users_local 为空

  Scenario: admin 使用正确口令登录成功
    Given 测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值
    When 派发 loginUser {username:"admin", password:该口令}
    Then auth.isLoggedIn 应为 true
    And auth.username 应为 "admin"
    And localforage 的 ForumLoginedUserName 应为 "admin"

  Scenario: admin 首次登录后写入 role=admin 的用户记录
    Given 测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值
    When 派发 loginUser {username:"admin", password:该口令}
    Then gm_forum_users_local 中 username 为 "admin" 的记录数应为 1
    And 该记录的 role 应为 "admin"
    And 再次登录后该记录数仍应为 1

  Scenario: 口令错误时拒绝且不写登录态
    Given 测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值
    When 派发 loginUser {username:"admin", password:"definitely-wrong-password"}
    Then 返回的错误信息应包含 "密码错误"
    And auth.isLoggedIn 应为 false
    And localforage 的 ForumLoginedUserName 应为 null

  Scenario: 非 admin 用户名一律拒绝
    Given 测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值
    When 派发 loginUser {username:"player1", password:该口令}
    Then auth.isLoggedIn 应为 false
    And localforage 的 ForumLoginedUserName 应为 null

  Scenario: 未登录时 Header 不渲染注册按钮
    Given auth.isLoggedIn 为 false
    When 渲染 Header
    Then 按角色 button 名称 "注册" 查询的结果应为 null
    And header 文本中 "注册" 的出现次数应为 0

  Scenario: 访问 register 路由被重定向到 login
    Given 论坛路由以 HashRouter 启动
    When 访问 "#/register"
    Then 当前路由应被替换为 "#/login"
    And RegisterPage 组件不应被渲染

  Scenario: authSlice 不再暴露注册能力
    When 读取 authSlice 模块的导出
    Then 不应存在导出 registerUser
    And 不应存在导出 checkUsernameAvailability
