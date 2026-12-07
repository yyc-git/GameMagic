Feature: 项目生命周期

  Scenario: 建项目后事件流有记录，撤销后回退
    Given 一个空的游戏项目根目录
    When 我创建名为 "bdd-demo" 需求为 "做一个方块跳跃游戏" 的项目
    Then 项目目录应包含占位符已替换的 index.html
    And 事件流至少有一条记录
    When 我撤销一步
    Then index.html 应回退为占位符
    And 项目应不在项目列表中
    And 事件流应包含 task.undo 且 index 与快照步号一致
