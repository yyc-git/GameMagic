@post-comment
Feature: 论坛发帖、列表与评论
  发帖后列表按创建时间倒序；评论只写入 gm_forum_comments_local；空库列表返回 0。

  Scenario: 发帖后列表按创建时间倒序返回
    Given 论坛数据库为空
    When 用户 "alice" 发布帖子 "第一篇"
    And 用户 "alice" 发布帖子 "第二篇"
    And 用户获取全部帖子列表
    Then 列表应返回 2 条帖子
    And 第 1 条帖子标题应为 "第二篇"

  Scenario: 评论写入 gm_forum_comments_local
    Given 论坛数据库为空
    When 用户 "alice" 发布帖子 "有评论的帖子"
    And 用户 "alice" 对刚发布的帖子评论 "第一条评论"
    Then gm_forum_comments_local 集合应有 1 条评论
    And 该评论内容应为 "第一条评论"

  Scenario: 空库列表返回 total 0 且 posts 为空
    Given 论坛数据库为空
    When 用户获取全部帖子列表
    Then 返回的 total 应为 0
    And 返回的 posts 应为空数组
