Feature: 游戏内核
  游戏内核负责装载游戏模组（game-modules），并在每一帧驱动它们。
  这是「游戏能跑起来」的最小闭环：init 一次，update 每帧一次。

  Scenario: 内核能加载游戏模组并跑一帧
    Given 有一个游戏模组 game-ui-home
    When 内核 init
    And 内核 update 一帧
    Then 内核应记录 init 已执行
    And 内核应记录 update 已执行一次
