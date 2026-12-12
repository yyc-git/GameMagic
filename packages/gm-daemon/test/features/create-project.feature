Feature: 项目生命周期

  Scenario: 建项目后撤销到基线不弃项目
    Given 一个空的游戏项目根目录
    When 我创建名为 "bdd-demo" 需求为 "做一个方块跳跃游戏" 的项目
    Then 项目目录应包含占位符已替换的 index.html
    And 第一个检查点应包含占位符已替换的 index.html
    And 事件流至少有一条记录
    When 我撤销一步
    Then 撤销应报 "nothing to undo"
    And index.html 不应包含占位符
    And 项目应仍在项目列表中
    And 事件流不应包含 project.revoked
