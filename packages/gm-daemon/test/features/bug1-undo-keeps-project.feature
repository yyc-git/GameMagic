@bug1
Feature: 撤销到基线不弃项目
  撤销是游标回退，不是删除项目。撤销到基线后项目仍 active，只是没有更多可撤销内容。

  Background:
    Given daemon 已在临时端口启动
    And 项目 "bug1-demo" 有基线检查点与后续检查点

  Scenario: 撤销到基线后项目仍可见且不能再撤销
    When 调用 state.undo 回退到基线
    Then index.html 应为基线快照内容
    And 项目 "bug1-demo" 的 config.revoked 不为 true
    And 项目 "bug1-demo" 仍在项目列表中
    When 再次调用 state.undo
    Then 应返回错误码 "E_CONFLICT"

  Scenario: 撤销到基线后仍可重做
    Given 调用 state.undo 回退到基线
    When 调用 state.redo
    Then index.html 应恢复为后续检查点内容
    And 项目 "bug1-demo" 仍在项目列表中
