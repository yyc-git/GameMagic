@platform-registry
Feature: 平台模组注册表只认种类
  作为平台内核
  我希望扫描每个模组 package 并按 kind 选择实现
  这样代码里不出现任何具体模组 id，也不依赖集中配置

  Background:
    Given 平台注册表已扫描 platform-modules/*/module.json
    And 每个 package 的 src/module.json 已被读取并与包元信息合并

  Scenario: 只有三个平台种类
    When 内核分别按种类 "platform.project" "platform.edit" "platform.run" 请求默认模组
    Then 每个种类都应解析到一个默认模组
    And 每种种类的默认模组 id 应为 "platform-project" "platform-edit" "platform-run"
    And 注册表中的平台种类数量应为 3
    And 注册表中不应存在模板种类
    And 返回结果不应包含任何文件系统绝对路径

  Scenario: 模板只作为资产存在
    When 读取平台种类列表
    Then 种类列表中不应包含任何模板类型条目
    And 资产库中应存在 "template.GameScaffold"
    And 模组 "platform-project" 的 assets.template 应为 "template.GameScaffold"

  Scenario: 每个模组是独立 package
    When 扫描 platform-modules 目录
    Then "platform-modules/platform-project/module.json" 应存在
    And "platform-modules/platform-project/src/module.json" 应存在
    And "platform-modules/platform-edit/module.json" 应存在
    And "platform-modules/platform-edit/src/module.json" 应存在
    And "platform-modules/platform-run/module.json" 应存在
    And "platform-modules/platform-run/src/module.json" 应存在
    And "platform-modules/platform-project/src" 中应包含 module.json 与 index.ts

  Scenario: 同种类多实现时按 priority 选择
    Given 存在两个 enabled 的 "platform.run" 模组，priority 分别为 100 和 10
    When 内核按种类 "platform.run" 请求默认模组
    Then 应选择 priority 为 100 的模组
    And 另一个模组应保留为 alternate

  Scenario: 种类无实现时返回结构化错误
    Given 注册表中不存在 "platform.missing" 种类
    When 内核按种类 "platform.missing" 请求默认模组
    Then 应返回错误 "E_MODULE_KIND_UNAVAILABLE"
    And 健康检查的 missing 列表应包含 "platform.missing"

  Scenario: 模组定义了未知步骤 op 时拒绝加载
    Given 某模组定义的步骤 op 为 "unknown.op"
    When 平台注册表加载该模组
    Then 该模组状态应为 "invalid-op"
    And 该模组不应成为任何种类的默认模组

  Scenario: 新增 package 不需要改集中配置
    Given 新增一个自包含的 "platform-modules/platform-extra/" package
    When 平台注册表重新扫描
    Then 该 package 应被自动发现
    And 不需要修改任何集中式模组配置文件

  Scenario: 源码中不出现具体模组 id
    When 搜索 packages 下所有 gm-* 的 src 中的 flow-ai-edit flow-new-game flow-run-game
    Then 搜索结果应为空

  Scenario: RPC 暴露平台模组视图
    When 通过 RPC 读取已注册的平台模组
    Then 返回结果应只包含 id、label 与 status
    And 返回结果中的平台种类数量应为 3
    And 返回结果不应包含任何文件系统绝对路径

  Scenario: 模板资产可通过 asset 根只读访问
    When 以 asset 根读取 "template.GameScaffold" 的 "index.html"
    Then 应返回文件内容
    And 以 asset 根写入应被拒绝 "E_FORBIDDEN"
