@bug2
Feature: 占位符不会在撤销与同名重建后出现
  第一次快照必须发生在占位符替换之后，冻结的内容不应含 {{PROJECT_NAME}} / {{REQUIREMENT}}。

  Background:
    Given daemon 已在临时端口启动
    And 已加载 platform-project 定义

  Scenario: 新建并撤销到基线后不含占位符
    When 用 platform-project 新建项目 "bug2-new"
    Then 项目 "bug2-new" 的 index.html 不含占位符
    And 项目 "bug2-new" 的第一个检查点不含占位符
    When 为项目 "bug2-new" 推进一个检查点并撤销
    Then 撤销后项目 "bug2-new" 的 index.html 不含占位符
    And 项目 "bug2-new" 仍在项目列表中

  Scenario: 同名重建旧 revoked 项目后不含占位符
    Given 已存在 revoked 的旧项目 "bug2-rebuild" 且含旧文件 "stale.txt"
    When 用 platform-project 重建同名项目 "bug2-rebuild"
    Then 项目 "bug2-rebuild" 的 index.html 不含占位符
    And 旧文件 "stale.txt" 不应存在
    And 项目 "bug2-rebuild" 仍在项目列表中
    And 项目 "bug2-rebuild" 的 config.revoked 不为 true
