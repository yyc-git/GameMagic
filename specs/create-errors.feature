@create-errors
Feature: 创建失败事件

  Scenario: 重复创建项目写入 error.create 事件
    Given 一个空的 v01 项目根目录
    When 创建名为 "dup-proj" 需求为 "first" 的项目
    And 再次创建同名项目
    Then 第二次创建应报已存在
    And 事件流应包含 error.create

  Scenario: 缺少需求写入 error.create 且项目不入列表
    Given 一个空的 v01 项目根目录
    When 创建名为 "no-req" 需求为空的项目
    Then 创建应报需求错误
    And 项目不应出现在项目列表
    And 事件目录应包含 error.create

  Scenario: v0.2 架构从不加载 legacy 流程
    Given v0.2 架构
    When 创建名为 "v02-proj" 需求为 "x" 的项目
    Then 创建应报不加载 legacy
    And flowRoute "ship" 应为 null
