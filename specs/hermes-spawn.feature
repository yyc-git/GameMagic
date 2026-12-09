@hermes-spawn
Feature: hermes 硬 deadline 与状态缓存

  Scenario: 命令永不退出时仍在硬 deadline 内返回 timedOut
    Given 一个永不退出的子进程命令
    When 以 softTimeout 500ms 调用 spawnHermes
    Then 应返回 timedOut
    And 耗时应在软超时加宽限加余量之内
    And 兜底路径应留下 hard deadline 原因

  Scenario: hermesStatus 第二次调用显著快于第一次
    Given hermes 状态缓存为空
    When 连续调用两次 hermesStatus
    Then 第二次应显著快于第一次
