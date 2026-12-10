@collection-isolation
Feature: 论坛集合与 GTS 隔离
  同一 CloudBase env 下，GameMagic 论坛集合必须使用 gm_forum_ 前缀，且与 GTS 的 forum_* 零交集。

  Scenario: 9 个逻辑键全部解析为 gm_forum_ 前缀
    When 解析论坛的 9 个集合逻辑键
    Then 每个生产解析结果都应等于 "gm_" 加逻辑名
    And 生产集合名与 GTS 的 forum_* 集合零交集
    And 每个本地解析结果都应等于生产名加 "_local" 后缀
    And 测试环境直接解析生产集合名应抛错
