Feature: 论坛发帖幂等
  同一用户在 5 分钟内重复提交同标题、同正文（忽略图片链接差异）的帖子时，
  数据库只保留第一条，返回已存在帖子的真实 _id，且不重复计数。

  Scenario: 首次发帖写入数据库
    Given 帖子标签 "bug" 可用
    And 当前用户 "Char123"
    And 当前时间为 "2026-12-03T14:59:00.000Z"
    When 用户 "Char123" 在 0 分钟提交标题 "Unknown Triggere 👾👾👾" 正文 "启动时报错"
    Then 数据库中应有 1 条帖子
    And 返回的帖子标题应为 "Unknown Triggere 👾👾👾"
    And 返回的帖子应有非空 _id
    And 用户 "Char123" 的 postCount 应为 1

  Scenario: 5 分钟内同标题同正文重复提交只保留一条
    Given 帖子标签 "bug" 可用
    And 当前用户 "Char123"
    And 当前时间为 "2026-12-03T14:59:00.000Z"
    When 用户 "Char123" 在 0 分钟提交标题 "Unknown Triggere 👾👾👾" 正文 "启动时报错"
    And 用户 "Char123" 在 3 分钟提交标题 "Unknown Triggere 👾👾👾" 正文 "启动时报错"
    Then 数据库中应有 1 条帖子
    And 第二次返回的 _id 应与第一次相同
    And 用户 "Char123" 的 postCount 应为 1

  Scenario: 同标题但正文不同允许新增
    Given 帖子标签 "bug" 可用
    And 当前用户 "Char123"
    And 当前时间为 "2026-12-03T14:59:00.000Z"
    When 用户 "Char123" 在 0 分钟提交标题 "启动报错" 正文 "闪退"
    And 用户 "Char123" 在 3 分钟提交标题 "启动报错" 正文 "卡在加载页"
    Then 数据库中应有 2 条帖子
    And 第二次返回的 _id 应与第一次不同

  Scenario: 不同用户同标题同正文允许新增
    Given 帖子标签 "bug" 可用
    And 当前用户 "Char123"
    And 当前时间为 "2026-12-03T14:59:00.000Z"
    When 用户 "Char123" 在 0 分钟提交标题 "启动报错" 正文 "闪退"
    And 用户 "Bob456" 在 3 分钟提交标题 "启动报错" 正文 "闪退"
    Then 数据库中应有 2 条帖子

  Scenario: 超过 5 分钟的同标题同正文允许新增
    Given 帖子标签 "bug" 可用
    And 当前用户 "Char123"
    And 当前时间为 "2026-12-03T14:59:00.000Z"
    When 用户 "Char123" 在 0 分钟提交标题 "启动报错" 正文 "闪退"
    And 用户 "Char123" 在 6 分钟提交标题 "启动报错" 正文 "闪退"
    Then 数据库中应有 2 条帖子

  Scenario: 同标题同正文换分区允许新增
    Given 帖子标签 "bug" 可用
    And 当前用户 "Char123"
    And 当前时间为 "2026-12-03T14:59:00.000Z"
    When 用户 "Char123" 在 0 分钟于分区 "tag_bug" 提交标题 "启动报错" 正文 "闪退"
    And 用户 "Char123" 在 3 分钟于分区 "tag_suggestion" 提交标题 "启动报错" 正文 "闪退"
    Then 数据库中应有 2 条帖子
    And 第二次返回的 _id 应与第一次不同

  Scenario: 存量帖缺 tagId 但 tagName 相同仍判重复
    Given 帖子标签 "bug" 可用
    And 当前用户 "Char123"
    And 当前时间为 "2026-12-03T14:59:00.000Z"
    And 存在一条缺 tagId 的同分区存量帖，标题 "启动报错" 正文 "闪退"
    When 用户 "Char123" 在 3 分钟提交标题 "启动报错" 正文 "闪退"
    Then 数据库中应有 1 条帖子
    And 返回的 _id 应与存量帖相同

  Scenario: 带图重复提交图片地址不同仍判为同一帖
    Given 帖子标签 "bug" 可用
    And 当前用户 "Char123"
    And 当前时间为 "2026-12-03T14:59:00.000Z"
    When 用户 "Char123" 在 0 分钟提交带图正文，标题 "启动报错"，图片地址 "https://img.example/a.png"
    And 用户 "Char123" 在 2 分钟提交带图正文，标题 "启动报错"，图片地址 "https://img.example/b.png"
    Then 数据库中应有 1 条帖子
    And 第二次返回的 _id 应与第一次相同
