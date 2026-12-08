# language: zh-CN
@module-loading
Feature: 前端模组加载与运行
  平台运行在浏览器中。宿主 gm-mod-host 从 daemon 拉取 manifest，
  校验协议后通过动态 import() 加载模组的 ESM bundle，
  并向模组注入项目上下文与类型化 RPC 客户端。

  Background:
    Given daemon 已在临时端口启动并绑定 127.0.0.1
    And 宿主已获得有效的 RPC Token

  Scenario: 列出并加载全部平台模组
    Given GET /api/mods 返回 4 个 manifest：flow-new-game、flow-run-game、flow-deploy、flow-ai-edit
    When 宿主逐个校验 protocolRange 与 permissions
    Then 4 个模组都应被接受
    And window.__GM_MOD_HOST__.loaded 应包含这 4 个 id

  Scenario: manifest 协议不兼容时拒绝加载
    Given 某个 manifest 的 protocolRange 为 "^9.0.0"
    When 宿主以当前 GM_PROTOCOL_VERSION "0.2.0" 校验
    Then 该模组应被标记为 incompatible
    And 其它模组仍应正常加载
    And 宿主应给出不兼容原因

  Scenario: 缺少 dist 产物时给出错误状态
    Given flow-deploy 的 dist/static/js/main.js 不存在
    When 宿主尝试加载全部模组
    Then flow-deploy 状态应为 error
    And 错误信息应包含缺失的产物路径
    And flow-new-game 仍应加载成功

  Scenario: 通过 import() 加载 ESM 入口
    Given flow-new-game 的 manifest entry 为 "./dist/static/js/main.js"
    When 宿主请求 /mods/flow-new-game/dist/static/js/main.js
    Then 响应状态应为 200
    And 响应内容类型应为 JavaScript
    And 宿主应能取得导出的 activate 函数

  Scenario: 模组拿到项目上下文与 RPC 客户端
    Given 当前选中项目 id 为 "demo"
    When flow-new-game 的 activate 被调用
    Then ctx.project.id 应为 "demo"
    And ctx.rpc 应暴露 fs 与 state 命名空间
    And ctx.events.subscribe 应为函数
    And ctx.ui.mount 应为函数

  Scenario: 模组声明越权 permission 被拒绝
    Given 某 manifest 的 permissions 包含 "shell.*"
    When 宿主校验 permissions
    Then 该模组应被拒绝加载
    And 拒绝原因应包含不被允许的权限名

  Scenario: 浏览器真实请求并执行 bundle
    Given 用户用 Chromium 打开平台首页
    When 页面完成加载
    Then Network 中应存在对 /mods/flow-new-game/dist/static/js/main.js 的 200 请求
    And window.__GM_MOD_HOST__.activated 应包含 flow-new-game
    And 页面不应出现未捕获的加载异常

  Scenario: 卸载模组时释放订阅
    Given flow-ai-edit 已 activate 并订阅了 SSE 事件
    When 宿主调用该模组的 deactivate
    Then 该模组注册的 SSE 订阅应被移除
    And 后续事件不应再投递给该模组
