@collections
Feature: 集合名解析与数据隔离
  GameMagic 论坛与 GTS 共用一个 CloudBase env，必须靠集合名前缀
  gm_forum_ 与本地 _local 后缀做隔离；测试环境必须熔断，禁止落到生产集合。

  Scenario: 生产环境解析为 gm_forum_ 前缀
    Given 使用生产分支解析
    When 解析 "forum_posts"
    Then 结果应为 "gm_forum_posts"

  Scenario: 本地环境解析为 gm_forum_ 且带 _local 后缀
    Given 使用本地分支解析
    When 解析 "forum_posts"
    Then 结果应为 "gm_forum_posts_local"

  Scenario: 测试环境强制生产名时熔断
    Given 使用生产分支并在测试环境解析
    When 解析 "forum_posts"
    Then 应抛出异常
    And 异常信息应包含 "测试环境禁止使用生产集合"

  Scenario: COLLECTION_NAMES 的 9 个集合全部使用新前缀
    When 读取 COLLECTION_NAMES 的全部值
    Then 值的数量应为 9
    And 每个值都应以 "gm_forum_" 开头
