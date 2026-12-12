Feature: 游戏内核
  游戏内核负责装载游戏模组（game-modules），并按种类驱动它们：
  page 模组在 init 时挂载并渲染，logic 模组在 frame 时先 update、page 之后再 render。

  Scenario: 内核能加载游戏模组并初始化
    Given 有一个游戏模组 game-ui-home
    When 内核 init
    Then 内核应记录 init 已执行

  Scenario: 内核按帧驱动 logic.update 与 page.render
    Given 内核装载了 game.logic 与 game.page 测试模组
    When 内核 frame 一帧
    Then logic 的 update 应被调用一次
    And page 的 render 应被调用一次

  Scenario: 内核按注册顺序 init
    Given 内核装载了测试模组 "first" "second"
    When 内核 init
    Then init 调用顺序应为 "first" "second"

  Scenario: 模组抛异常时中止本帧
    Given 内核装载了会抛异常的模组和后续模组
    When 内核 frame 一帧
    Then frame 应抛出 "boom"
    And 抛异常模组之后的模组不应被驱动
