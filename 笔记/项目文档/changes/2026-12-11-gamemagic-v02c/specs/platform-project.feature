@platform-module @kind-platform-project
Feature: platform.project 新建项目模组
  作为平台用户
  我希望通过 platform.project 种类创建项目
  这样内核只需知道种类，不需要知道具体模组 id

  Background:
    Given 平台注册表已扫描 platform-modules/*/module.json
    And 每个 package 的 src/module.json 已被读取并与包元信息合并
    And 资产库中存在资产 "template.GameScaffold"

  Scenario: 按种类解析默认新建项目模组
    When 内核按种类 "platform.project" 请求默认模组
    Then 应解析到且仅解析到一个默认模组
    And 该模组的种类应为 "platform.project"
    And 该模组定义中应声明步骤 "validate-input"
    And 该模组定义中应声明步骤 "instantiate-template"
    And 该模组定义中应声明步骤 "verify-scaffold"
    And 该模组定义中应声明步骤 "commit"

  Scenario: 新建项目替换两个占位符并生成首个检查点
    Given 不存在项目 "star-story"
    When 按种类 "platform.project" 新建名为 "星空物语" 需求为 "一个关于星空的小游戏" 的项目 "star-story"
    Then 项目目录 index.html 应包含 "<title>星空物语</title>"
    And 项目目录 index.html 应包含 "一个关于星空的小游戏"
    And 项目目录 index.html 不应包含 "{{PROJECT_NAME}}"
    And 项目目录 index.html 不应包含 "{{REQUIREMENT}}"
    And 应写入事件 "project.created"
    And 应存在首个检查点

  Scenario: 模板实例化后才允许快照
    Given 不存在项目 "snapshot-order"
    When 按种类 "platform.project" 新建项目 "snapshot-order"
    Then 第一个检查点中的 index.html 不应包含 "{{PROJECT_NAME}}"
    And 第一个检查点中的 index.html 不应包含 "{{REQUIREMENT}}"

  Scenario: 脚手架完整性检查失败时中止
    Given 资产 "template.GameScaffold" 缺少 "dist/server.js"
    When 按种类 "platform.project" 新建项目 "broken-scaffold"
    Then 步骤 "verify-scaffold" 应失败
    And 事件流应包含 "step.failed"
    And 返回结果应包含 failedStep "verify-scaffold"

  Scenario: 新建流程没有 E2E 步骤
    When 内核按种类 "platform.project" 请求默认模组
    Then 该模组定义中不应声明步骤 "e2e"
    And 该模组定义中不应声明步骤 "verify.e2e"

  Scenario: 参数不符合 schema 时拒绝执行
    When 按种类 "platform.project" 新建缺少需求描述的项目
    Then 应返回错误 "E_BAD_PARAMS"
    And 不应执行任何步骤
