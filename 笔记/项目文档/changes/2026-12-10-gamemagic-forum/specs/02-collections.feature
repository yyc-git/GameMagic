@collections
Feature: 集合名解析与数据隔离
  GameMagic 论坛与 GTS-Play 共用同一个 CloudBase env，必须靠集合名前缀
  gm_forum_ 与本地 _local 后缀做隔离；测试环境必须熔断，禁止落到生产集合。

  Scenario: 生产环境解析为 gm_forum_ 前缀
    Given IS_LOCAL_ENV 为 false
    When 调用 getCollectionName("forum_posts")
    Then 返回值应等于 "gm_forum_posts"
    And 返回值不应等于 "forum_posts"

  Scenario: 本地环境解析为 gm_forum_ 且带 _local 后缀
    Given IS_LOCAL_ENV 为 true
    When 调用 getCollectionName("forum_posts")
    Then 返回值应等于 "gm_forum_posts_local"

  Scenario: COLLECTION_NAMES 的 9 个集合全部使用新前缀
    When 读取 COLLECTION_NAMES 的全部值
    Then 值的数量应为 9
    And 每个值都应以 "gm_forum_" 开头
    And 值中不应出现未加 gm_ 前缀的 "forum_posts"

  Scenario: 测试环境强制生产名时熔断
    Given process.env.NODE_ENV 为 "test"
    And 强制按生产分支解析集合名
    When 调用 getCollectionName("forum_posts")
    Then 应抛出异常
    And 异常信息应包含 "测试环境禁止使用生产集合"

  Scenario: 与 GTS 集合零交集
    Given IS_LOCAL_ENV 为 false
    When 分别解析 9 个逻辑集合名
    Then 解析结果集合中不应包含 "forum_posts"
    And 解析结果集合中不应包含 "forum_notifications"
    And 解析结果集合中不应包含 "forum_users"
