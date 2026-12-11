@bug2 @placeholder
Feature: 新建与重建项目都必须替换占位符
  作为平台用户
  我希望撤销或重建之后运行项目不再看到占位符
  这样页面显示的是项目名和需求描述

  Background:
    Given 平台注册表已扫描 platform-modules/*/module.json
    And 资产库中存在资产 "template.GameScaffold"

  Scenario: 首次新建项目后两个占位符都被替换
    When 按种类 "platform.project" 新建名为 "星空物语" 需求为 "一个关于星空的小游戏" 的项目 "star-story"
    Then index.html 应包含 "星空物语"
    And index.html 应包含 "一个关于星空的小游戏"
    And index.html 不应包含 "{{PROJECT_NAME}}"
    And index.html 不应包含 "{{REQUIREMENT}}"

  Scenario: 首次快照发生在占位符替换之后
    When 按种类 "platform.project" 新建项目 "snapshot-order"
    Then 最早的检查点中的 index.html 不应包含 "{{PROJECT_NAME}}"
    And 最早的检查点中的 index.html 不应包含 "{{REQUIREMENT}}"

  Scenario: 增加内容后撤销到基线不显示占位符
    Given 项目 "star-story" 已创建
    And 已通过编辑流程在 index.html 增加一段文字
    When 调用 state.undo 直到游标为 0
    Then index.html 不应包含 "{{PROJECT_NAME}}"
    And index.html 不应包含 "{{REQUIREMENT}}"
    And 项目 "star-story" 仍应出现在项目列表中

  Scenario: 旧数据弃用后同名重建，运行不显示占位符
    Given 项目 "star-story" 的旧数据中 config.revoked 为 true
    When 按种类 "platform.project" 同名重建项目 "star-story" 需求为 "重建后的需求"
    And 对项目 "star-story" 执行运行流程
    Then 运行的页面应包含 "星空物语"
    And 运行的页面应包含 "重建后的需求"
    And 运行的页面不应包含 "{{PROJECT_NAME}}"
    And 运行的页面不应包含 "{{REQUIREMENT}}"

  Scenario: 重建时清空旧检查点避免回退到占位符状态
    Given 项目 "star-story" 的旧数据中 config.revoked 为 true
    When 按种类 "platform.project" 同名重建项目 "star-story"
    Then 旧 task 的检查点不应被继续使用
    And 新任务的第一个检查点中的 index.html 不应包含占位符

  Scenario: v01 过渡路径也替换项目名
    Given 当前架构为 v01
    When 通过 v01 创建名为 "旧路径" 需求为 "旧需求" 的项目
    Then index.html 不应包含 "{{PROJECT_NAME}}"
    And index.html 不应包含 "{{REQUIREMENT}}"
