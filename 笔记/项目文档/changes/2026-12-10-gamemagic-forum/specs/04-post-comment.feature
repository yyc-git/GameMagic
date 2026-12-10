@post-comment
Feature: 发帖、列表时间倒序与评论
  使用内存假 DB 或本地集合 gm_forum_posts_local / gm_forum_comments_local，
  验证移植后最核心的读写链路。

  Background:
    Given 以 admin 登录态初始化 ForumService
    And 使用内存假 DB（不连接真实 CloudBase）
    And 本地集合名解析为 gm_forum_posts_local 与 gm_forum_comments_local

  Scenario: 发帖后列表按时间倒序返回
    Given 依次创建帖子 "A"（createdAt=1000）、"B"（createdAt=2000）、"C"（createdAt=3000）
    When 调用 getPostList {page:1, pageSize:20}
    Then 返回的帖子数量应为 3
    And 返回的标题顺序应为 ["C", "B", "A"]

  Scenario: 评论挂到指定帖子并累加计数
    Given 已存在帖子 "C"（postId="post_c"）
    When 调用 addComment {postId:"post_c", content:"第一条评论", authorName:"admin"}
    Then post_c 的评论数量应为 1
    And 该评论的 content 应为 "第一条评论"
    And getPostById("post_c") 的 commentCount 应为 1

  Scenario: 评论只落在 gm_forum_comments_local
    Given 已存在帖子 "C"（postId="post_c"）
    When 调用 addComment {postId:"post_c", content:"隔离检查"}
    Then 假 DB 中被写入的集合名应为 "gm_forum_comments_local"
    And 写入集合名不应等于 "forum_comments"
    And 写入集合名不应等于 "forum_comments_local"

  Scenario: 空帖列表返回 0 条
    Given 假 DB 中没有任何帖子
    When 调用 getPostList {page:1, pageSize:20}
    Then 返回的帖子数量应为 0
