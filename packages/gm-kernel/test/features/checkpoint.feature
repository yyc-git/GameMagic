@checkpoint
Feature: 检查点

  Scenario: 快照后恢复回滚文件但保留事件
    Given 一个带事件的项目存储
    When 创建快照 "before change"
    Then 快照序号应为 1
    When 修改 index.html 为 v2 并新建 node_modules
    And 恢复到该快照
    Then index.html 应回滚为 v1
    And node_modules 应被删除
    And 事件目录应仍有记录

  Scenario: 恢复拒绝未知序号
    Given 一个带事件的项目存储
    When 恢复到序号 99
    Then 应报 not found

  Scenario: 历史有上限且归档有二级上限
    Given 一个带事件的项目存储
    When 连续创建超过上限的快照
    Then 活动快照数应等于上限
    And 归档快照数应为 20
    When 再连续创建超过归档上限的快照
    Then 活动快照数不应超过上限
    And 归档快照数不应超过归档上限

  Scenario: 删除检查点同时删除归档条目
    Given 一个带事件的项目存储
    When 连续创建超过上限 5 个快照
    Then 归档应有 5 个
    When 删除最早归档的检查点
    Then 删除应返回 true 且目录不存在
    And 归档中不应再有该序号

  Scenario: 推进时 task.checkpoints 遵守同一上限
    Given 一个带事件的项目存储
    When 启动包含超过上限步骤的任务并推进到末尾
    Then task 检查点数不应超过上限
    And cursor 应等于检查点数减一
