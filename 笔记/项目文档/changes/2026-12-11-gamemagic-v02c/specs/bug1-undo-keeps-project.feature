@bug1 @undo
Feature: 撤销不得导致项目被弃用
  作为平台用户
  我希望撤销只是回退步骤
  这样项目不会因为撤销到基线而消失

  Background:
    Given 已存在项目 "star-story" 且已有两个检查点

  Scenario: 从第二个检查点撤销后项目仍可见
    Given 当前游标为 1
    When 调用 state.undo
    Then 游标应变为 0
    And 项目 "star-story" 的 config.revoked 不应为 true
    And 项目 "star-story" 仍应出现在项目列表中

  Scenario: 已经到基线时再撤销只报错不弃用
    Given 当前游标为 0
    When 调用 state.undo
    Then 应返回错误 "nothing to undo"
    And 项目 "star-story" 的 config.revoked 不应为 true
    And 项目文件不应发生变化

  Scenario: 撤销后可以重做
    Given 当前游标为 1
    When 调用 state.undo 后再调用 state.redo
    Then 游标应回到 1
    And 项目 "star-story" 仍应可见

  Scenario: 连续撤销不会产生新的 revoked
    Given 项目 "star-story" 的 config 中没有 revoked 字段
    When 连续调用 state.undo 直到到达基线
    Then config 中仍不应出现 revoked
    And 不应写入事件 "project.revoked"
    And 项目 "star-story" 仍应出现在项目列表中

  Scenario: 旧数据中已弃用的项目保持不可见
    Given 项目 "legacy-revoked" 的 config.revoked 为 true
    When 刷新项目列表
    Then 项目列表中不应出现 "legacy-revoked"
    And 对项目 "legacy-revoked" 执行运行流程应返回错误 "E_PROJECT_REVOKED"

  Scenario: 本轮没有删除项目入口
    When 查询平台公开 RPC 方法列表
    Then 方法列表中不应包含 "project.delete"
    And 平台种类列表中不应包含 "platform.delete"

  Scenario: 撤销到基线不清空项目文件
    Given 当前游标为 1
    When 调用 state.undo
    Then 项目目录应仍然存在
    And 项目 meta 目录应仍然存在
