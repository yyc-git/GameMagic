Feature: 游戏内核
  游戏内核负责装载游戏模组（game-modules），并在每一帧驱动它们。
  这是「游戏能跑起来」的最小闭环：init 一次，update/render 每帧各一次。

  Scenario: 内核能加载游戏模组并跑一帧
    Given 有一个游戏模组 game-ui-home
    When 内核 init
    And 内核 update 一帧
    Then 内核应记录 init 已执行
    And 内核应记录 update 已执行一次

  Scenario: 内核按帧驱动 update 与 render
    Given 内核装载了带 render 的测试模组
    When 内核 frame 一帧
    Then 同一帧内 update 与 render 都应被调用

  Scenario: 内核按注册顺序 init
    Given 内核装载了测试模组 "first" "second"
    When 内核 init
    Then init 调用顺序应为 "first" "second"

  Scenario: 模组抛异常时中止本帧
    Given 内核装载了会抛异常的模组和后续模组
    When 内核 frame 一帧
    Then frame 应抛出 "boom"
    And 抛异常模组之后的模组不应被驱动
