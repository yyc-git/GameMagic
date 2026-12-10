@notifications
Feature: 通知列表与已读
  通知读写走 gm_forum_notifications 集合；按帖已读优先调云函数
  gm-forum-notifications，云函数不可用时降级为逐条 doc.update。

  Background:
    Given 以 admin 登录态初始化 ForumService
    And 使用内存假 DB（不连接真实 CloudBase）

  Scenario: 通知列表按时间倒序返回未读通知
    Given gm_forum_notifications_local 中有 2 条 targetUsername="admin"、isRead=false 的通知
    And 两条通知的 createdAt 分别为 1000 与 2000
    When 调用 getNotifications {username:"admin"}
    Then 返回的通知数量应为 2
    And 第一条通知的 createdAt 应为 2000
    And 两条通知的 isRead 应均为 false

  Scenario: 打开帖子后该帖相关通知标记已读
    Given gm_forum_notifications_local 中有 2 条 postId="post_1"、isRead=false 的通知
    When 调用 markAsReadByPost {username:"admin", postId:"post_1"}
    Then postId="post_1" 的通知 isRead 应均为 true
    And username="admin" 的未读通知数量应为 0

  Scenario: 云函数不可用时逐条降级仍能标记已读
    Given 调用云函数 "gm-forum-notifications" 时抛出异常
    And gm_forum_notifications_local 中有 1 条 postId="post_2"、isRead=false 的通知
    When 调用 markAsReadByPost {username:"admin", postId:"post_2"}
    Then 该通知的 isRead 应为 true
    And 不应向调用方抛出异常

  Scenario: 通知集合名隔离
    Given 已存在 1 条 admin 的未读通知
    When 调用 getNotifications {username:"admin"}
    Then 假 DB 中查询的集合名应为 "gm_forum_notifications_local"
    And 查询集合名不应等于 "forum_notifications"
