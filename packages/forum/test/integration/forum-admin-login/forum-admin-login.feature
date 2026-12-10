@admin-login
Feature: admin 单账号登录与关闭注册
  D2=B：论坛关闭注册入口，只有 admin 能登录。
  D7：口令不落明文，登录时用构建期注入的 PBKDF2 盐与哈希做前端比对。

  Scenario: admin 使用正确口令登录成功
    Given 构建期已注入 admin 的 salt/hash/iterations（测试用固定值）
    And 测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值
    When 派发 loginUser {username:"admin", password:该口令}
    Then auth.isLoggedIn 应为 true
    And auth.username 应为 "admin"
    And localforage 的 ForumLoginedUserName 应为 "admin"
    And gm_forum_users_local 中应存在 username "admin" 且 role "admin"

  Scenario: 口令错误时拒绝且不写登录态
    Given 构建期已注入 admin 的 salt/hash/iterations（测试用固定值）
    And 测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值
    When 派发 loginUser {username:"admin", password:"definitely-wrong-password"}
    Then 返回的错误信息应包含 "密码错误"
    And auth.isLoggedIn 应为 false
    And localforage 的 ForumLoginedUserName 应为 null

  Scenario: 非 admin 用户名一律拒绝
    Given 构建期已注入 admin 的 salt/hash/iterations（测试用固定值）
    And 测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值
    When 派发 loginUser {username:"player1", password:该口令}
    Then auth.isLoggedIn 应为 false
    And localforage 的 ForumLoginedUserName 应为 null

  Scenario: 访问 register 路由被重定向到 login
    Given 论坛路由以 HashRouter 启动
    When 访问 "#/register"
    Then 当前路由应被替换为 "#/login"
    And RegisterPage 组件不应被渲染

  Scenario: Header 不渲染注册入口
    Given 论坛语言为中文
    When 渲染论坛 Header
    Then 页面中与注册相关的按钮与链接数量应为 0

  Scenario: authSlice 不再导出注册能力
    Then authSlice 模块不应导出 "registerUser"
    And authSlice 模块不应导出 "checkUsernameAvailability"
