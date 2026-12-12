@undo-redo
Feature: 撤销与重做往返
  任务用 {checkpoints[], cursor} 游标模型。undo 回退到 cursor-1，
  redo 前进到 cursor+1；undo 后做新操作会截断 redo 栈。

  Background:
    Given 项目 "demo" 已创建并记录了 scaffold 检查点
    And task.json 中 cursor 为 0

  Scenario: undo 后 redo 再 undo 文件与事件一致
    Given 任务前进到 step 2 并产生检查点 seq 2
    When 调用 state.undo {projectId:"demo"}
    Then 项目文件应恢复到 seq 1 的快照
    And 应写入事件 task.undo
    When 调用 state.redo {projectId:"demo"}
    Then 项目文件应恢复到 seq 2 的快照
    And 应写入事件 task.redo
    When 再次调用 state.undo
    Then 项目文件应再次恢复到 seq 1 的快照
    And 三次文件哈希应与各自的快照一致

  Scenario: redo 后 undo
    Given 已执行一次 undo，cursor 为 1
    When 调用 state.redo
    Then cursor 应变为 2
    And index 应等于 checkpoints[2].step
    When 调用 state.undo
    Then cursor 应回到 1
    And index 应等于 checkpoints[1].step

  Scenario: 连续多次撤销与重做
    Given 任务已产生 4 个检查点，cursor 为 3
    When 连续调用 state.undo 三次
    Then cursor 应为 0
    And 无可撤销时应抛出 "nothing to undo"
    When 连续调用 state.redo 三次
    Then cursor 应回到 3
    And 每次恢复的文件哈希应与对应快照一致

  Scenario: 撤销后新操作截断重做栈
    Given 已产生 4 个检查点，cursor 为 3
    When 调用 state.undo 一次，cursor 变为 2
    And 执行一次新操作并创建新检查点
    Then checkpoints 长度应被截断为 3
    And cursor 应指向新检查点
    When 调用 state.redo
    Then 应抛出 "nothing to redo"

  Scenario: 撤销到基线不弃项目
    Given cursor 为 1，checkpoints[0] 为 scaffold
    When 调用 state.undo 回退到 cursor 0
    Then 应写入事件 task.undo
    And 不应写入事件 project.revoked
    And 项目在列表中应可见
    When 再次调用 state.undo
    Then 应抛出 "nothing to undo"
    And 项目应仍在项目列表中
    When 调用 state.redo
    Then 项目文件应恢复到 seq 2 的快照

  Scenario: 重启后游标保留
    Given cursor 为 2 且存在 3 个检查点
    When daemon 重启并重新读取 task.json
    Then cursor 应仍为 2
    And 调用 state.redo 应能前进到 3

  Scenario: 没有可撤销内容时报错
    Given cursor 为 0
    When 调用 state.undo
    Then 应抛出 "nothing to undo"
    And 项目文件不应发生变化

  Scenario: 没有可重做内容时报错
    Given cursor 等于 checkpoints 长度减一
    When 调用 state.redo
    Then 应抛出 "nothing to redo"
    And 项目文件不应发生变化
