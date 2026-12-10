Feature: Forum Notification System
  As a forum user
  I want to receive notifications when someone interacts with my content
  So that I can stay engaged with the community

  Background:
    Given the user "player1" is logged in

  # ============================================================
  # Notification Creation — reply_comment
  # ============================================================

  Scenario: 回复评论时通知原评论作者
    Given 帖子 "postA" 存在，作者为 "player2"
    And 帖子 "postA" 有评论 "commentA"，作者为 "player2"
    When 用户 "player1" 回复评论 "commentA" (帖子 "postA")，内容为 "回复内容"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | reply_comment |
      | targetUsername | player2       |
      | sourceUsername | player1       |
      | postId         | postA         |
      | commentId      | (存在)        |
    And 该通知的 isRead 为 false

  Scenario: 回复自己的评论不产生通知
    Given 帖子 "postA" 存在，作者为 "player1"
    And 帖子 "postA" 有评论 "commentB"，作者为 "player1"
    When 用户 "player1" 回复评论 "commentB" (帖子 "postA")，内容为 "自己的回复"
    Then gm_forum_notifications 集合中不存在任何 type 为 reply_comment 的记录

  # ============================================================
  # Notification Creation — comment_post
  # ============================================================

  Scenario: 评论帖子时通知帖子作者
    Given 帖子 "postB" 存在，作者为 "player2"
    When 用户 "player1" 评论帖子 "postB"，内容为 "好帖子"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | comment_post  |
      | targetUsername | player2       |
      | sourceUsername | player1       |
      | postId         | postB         |

  Scenario: 评论自己的帖子不产生通知
    Given 帖子 "postC" 存在，作者为 "player1"
    When 用户 "player1" 评论帖子 "postC"，内容为 "自己的评论"
    Then gm_forum_notifications 集合中不存在任何 type 为 comment_post 的记录

  # ============================================================
  # Notification Creation — like_post
  # ============================================================

  Scenario: 点赞帖子时通知帖子作者
    Given 帖子 "postD" 存在，作者为 "player2"
    And 帖子 "postD" 的当前 likeCount 为 5
    When 用户 "player1" 点赞帖子 "postD"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | like_post     |
      | targetUsername | player2       |
      | sourceUsername | player1       |
      | postId         | postD         |
    And likePost 操作返回 liked 为 true

  Scenario: 取消点赞不产生通知
    Given 帖子 "postE" 存在，作者为 "player2"
    And 用户 "player1" 已点赞帖子 "postE"
    When 用户 "player1" 取消点赞帖子 "postE"
    Then gm_forum_notifications 集合中不存在任何 type 为 like_post 且 sourceUsername 为 player1 的记录

  Scenario: 点赞自己的帖子不产生通知
    Given 帖子 "postF" 存在，作者为 "player1"
    When 用户 "player1" 点赞帖子 "postF"
    Then gm_forum_notifications 集合中不存在任何 type 为 like_post 的记录

  # ============================================================
  # Notification Creation — share_post
  # ============================================================

  Scenario: 分享帖子时通知帖子作者
    Given 帖子 "postG" 存在，作者为 "player2"
    When 用户 "player1" 分享帖子 "postG"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | share_post    |
      | targetUsername | player2       |
      | sourceUsername | player1       |
      | postId         | postG         |

  Scenario: 分享自己的帖子不产生通知
    Given 帖子 "postH" 存在，作者为 "player1"
    When 用户 "player1" 分享帖子 "postH"
    Then gm_forum_notifications 集合中不存在任何 type 为 share_post 的记录

  # ============================================================
  # Notification Creation — new_post (admin)
  # ============================================================

  Scenario: 非管理员发帖时通知管理员
    Given 管理员用户 "admin" 存在
    And 用户 "player1" 不是管理员
    When 用户 "player1" 创建帖子 "postI"，标签 "讨论"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | new_post      |
      | targetUsername | admin         |
      | sourceUsername | player1       |

  Scenario: 管理员自己发帖不产生 new_post 通知
    Given 管理员用户 "admin" 存在
    And 用户 "admin" 是管理员
    When 用户 "admin" 创建帖子 "postJ"，标签 "公告"
    Then gm_forum_notifications 集合中不存在任何 type 为 new_post 的记录

  # ============================================================
  # Notification Creation — new_comment (admin)
  # ============================================================

  Scenario: 非管理员评论时通知管理员
    Given 管理员用户 "admin" 存在
    And 帖子 "postK" 存在，作者为 "player2"
    And 用户 "player1" 不是管理员
    When 用户 "player1" 评论帖子 "postK"，内容为 "评论内容"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | new_comment   |
      | targetUsername | admin         |
      | sourceUsername | player1       |
      | postId         | postK         |

  Scenario: 管理员评论不产生 new_comment 通知
    Given 管理员用户 "admin" 存在
    And 帖子 "postL" 存在，作者为 "player2"
    And 用户 "admin" 是管理员
    When 用户 "admin" 评论帖子 "postL"，内容为 "管理回复"
    Then gm_forum_notifications 集合中不存在任何 type 为 new_comment 的记录

  # ============================================================
  # Notification Query — getNotifications
  # ============================================================

  Scenario: 查询通知列表（分页）
    Given 用户 "player1" 有 15 条通知
    When 用户 "player1" 查询通知列表，第 1 页，每页 10 条
    Then 返回 10 条通知，总共 15 条
    And 通知按 createdAt 降序排列

  # ============================================================
  # Notification — Mark as Read
  # ============================================================

  Scenario: 标记单条通知为已读
    Given 用户 "player1" 有 1 条未读通知 "notifA"
    When 用户 "player1" 标记通知 "notifA" 为已读
    Then 通知 "notifA" 的 isRead 为 true

  Scenario: 标记全部通知为已读
    Given 用户 "player1" 有 5 条未读通知
    When 用户 "player1" 标记全部通知为已读
    Then 用户 "player1" 的所有通知 isRead 为 true

  # ============================================================
  # Notification — getUnreadCount
  # ============================================================

  Scenario: 获取未读通知数
    Given 用户 "player1" 有 3 条未读通知
    When 用户 "player1" 查询未读通知数
    Then 返回未读数 3

  # ============================================================
  # Notification — deleteNotification
  # ============================================================

  Scenario: 删除通知
    Given 用户 "player1" 有 1 条通知 "notifB"
    When 用户 "player1" 删除通知 "notifB"
    Then gm_forum_notifications 集合中不存在 _id 为 notifB 的记录

  # ============================================================
  # Error Handling — DB failure
  # ============================================================

  Scenario: 通知创建失败不影响主操作
    Given 帖子 "postM" 存在，作者为 "player2"
    When 用户 "player1" 评论帖子 "postM"（此时通知写入失败）
    Then 评论创建仍然成功
    And 帖子 "postM" 的 commentCount 增加了 1

  # ============================================================
  # Notification Creation — delete_comment (with preview)
  # ============================================================

  Scenario: 删除评论时通知评论作者，并包含评论内容预览
    Given 帖子 "postN" 存在，作者为 "player2"
    And 帖子 "postN" 有评论 "commentN"，作者为 "player1"，内容为 "被删除的评论内容预览"
    When 用户 "player2" 删除评论 "commentN"（帖子 "postN"）
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | delete_comment |
      | targetUsername | player1        |
      | sourceUsername | player2        |
      | postId         | postN          |
    And 该通知的 commentPreview 为 "被删除的评论内容预览"

  # ============================================================
  # Notification — Admin Notifications for Edit/Delete
  # ============================================================

  Scenario: 普通用户编辑别人的帖子时通知所有管理员和帖子作者
    Given 管理员用户 "admin1" 存在
    And 管理员用户 "admin2" 存在
    And 用户 "user1" 不是管理员
    And 用户 "user2" 不是管理员
    And 帖子 "post-edit-1" 存在，作者为 "user1"
    When 用户 "user2" 编辑帖子 "post-edit-1"，修改标题为 "新标题"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | edit_post     |
      | targetUsername | user1         |
      | sourceUsername | user2         |
    And gm_forum_notifications 集合中存在一条记录:
      | type           | admin_edit_post |
      | targetUsername | admin1          |
      | sourceUsername | user2           |
    And gm_forum_notifications 集合中存在一条记录:
      | type           | admin_edit_post |
      | targetUsername | admin2          |
      | sourceUsername | user2           |

  Scenario: 管理员编辑自己的帖子不产生任何 edit_post 通知
    Given 管理员用户 "admin1" 存在
    And 管理员用户 "admin2" 存在
    And 帖子 "post-edit-2" 存在，作者为 "admin1"
    When 用户 "admin1" 编辑帖子 "post-edit-2"，修改标题为 "管理员新标题"
    Then gm_forum_notifications 集合中不存在 type 为 edit_post 且 sourceUsername 为 "admin1" 的记录

  Scenario: 普通用户删除别人的帖子时通知所有管理员和帖子作者
    Given 管理员用户 "admin1" 存在
    And 管理员用户 "admin2" 存在
    And 用户 "user1" 不是管理员
    And 用户 "user2" 不是管理员
    And 帖子 "post-del-1" 存在，作者为 "user1"
    When 用户 "user2" 删除帖子 "post-del-1"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | delete_post   |
      | targetUsername | user1         |
      | sourceUsername | user2         |
    And gm_forum_notifications 集合中存在一条记录:
      | type           | admin_delete_post |
      | targetUsername | admin1            |
      | sourceUsername | user2             |
    And gm_forum_notifications 集合中存在一条记录:
      | type           | admin_delete_post |
      | targetUsername | admin2            |
      | sourceUsername | user2             |

  Scenario: 管理员删除别人的帖子时通知其他管理员和帖子作者（不通知自己）
    Given 管理员用户 "admin1" 存在
    And 管理员用户 "admin2" 存在
    And 用户 "user1" 不是管理员
    And 帖子 "post-del-2" 存在，作者为 "user1"
    When 用户 "admin1" 删除帖子 "post-del-2"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | delete_post   |
      | targetUsername | user1         |
      | sourceUsername | admin1        |
    And gm_forum_notifications 集合中存在一条记录:
      | type           | admin_delete_post |
      | targetUsername | admin2            |
      | sourceUsername | admin1            |
    And gm_forum_notifications 集合中不存在 type 为 delete_post 且 targetUsername 为 "admin1" 的记录

  # ============================================================
  # Notification Dedup — 管理员身兼多角时只收一条通知
  # ============================================================

  Scenario: 管理员帖子 + 用户顶层评论 → 管理员只收到 comment_post（不重复 new_comment）
    Given 管理员用户 "admin1" 存在
    And 管理员用户 "admin2" 存在
    And 用户 "player1" 不是管理员
    And 帖子 "postD1" 存在，作者为 "admin1"
    When 用户 "player1" 评论帖子 "postD1"，内容为 "好帖子，点赞"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | comment_post  |
      | targetUsername | admin1        |
      | sourceUsername | player1       |
      | postId         | postD1        |
    And gm_forum_notifications 集合中不存在 type 为 new_comment 且 targetUsername 为 admin1 的记录
    And gm_forum_notifications 集合中存在一条记录:
      | type           | new_comment   |
      | targetUsername | admin2        |
      | sourceUsername | player1       |
      | postId         | postD1        |

  Scenario: 管理员发帖+管理员评论+用户回复 → 管理员只收到 reply_comment（不重复 comment_post 和 new_comment）
    Given 管理员用户 "admin1" 存在
    And 管理员用户 "admin2" 存在
    And 用户 "player1" 不是管理员
    And 帖子 "postD2" 存在，作者为 "admin1"
    And 帖子 "postD2" 有评论 "commentA"，作者为 "admin1"
    When 用户 "player1" 回复评论 "commentA" (帖子 "postD2")，内容为 "回复管理员的评论"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | reply_comment |
      | targetUsername | admin1        |
      | sourceUsername | player1       |
      | postId         | postD2        |
      | commentId      | (存在)        |
    And gm_forum_notifications 集合中不存在 type 为 comment_post 且 targetUsername 为 admin1 的记录
    And gm_forum_notifications 集合中不存在 type 为 new_comment 且 targetUsername 为 admin1 的记录
    And gm_forum_notifications 集合中存在一条记录:
      | type           | new_comment   |
      | targetUsername | admin2        |
      | sourceUsername | player1       |
      | postId         | postD2        |

  # ============================================================
  # Regression — 普通用户间通知互不重复
  # ============================================================

  Scenario: 普通用户评论普通帖子 → 帖子作者收到 comment_post（不产生 new_comment 误伤）
    Given 管理员用户 "admin1" 存在
    And 用户 "player1" 不是管理员
    And 用户 "player2" 不是管理员
    And 帖子 "postD3" 存在，作者为 "player2"
    When 用户 "player1" 评论帖子 "postD3"，内容为 "普通评论"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | comment_post  |
      | targetUsername | player2       |
      | sourceUsername | player1       |
      | postId         | postD3        |
    And gm_forum_notifications 集合中不存在 type 为 new_comment 且 targetUsername 为 player2 的记录
    And gm_forum_notifications 集合中存在一条记录:
      | type           | new_comment   |
      | targetUsername | admin1        |
      | sourceUsername | player1       |
      | postId         | postD3        |

  Scenario: 普通用户回复普通用户的评论 → 双方各收一条不重复
    Given 管理员用户 "admin1" 存在
    And 用户 "player1" 不是管理员
    And 用户 "player2" 不是管理员
    And 帖子 "postD4" 存在，作者为 "player2"
    And 帖子 "postD4" 有评论 "commentB"，作者为 "player2"
    When 用户 "player1" 回复评论 "commentB" (帖子 "postD4")，内容为 "回复你的评论"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | comment_post  |
      | targetUsername | player2       |
      | sourceUsername | player1       |
      | postId         | postD4        |
    And gm_forum_notifications 集合中存在一条记录:
      | type           | reply_comment |
      | targetUsername | player2       |
      | sourceUsername | player1       |
      | postId         | postD4        |
    And 存在以上两条记录且 type 不同
    And gm_forum_notifications 集合中存在一条记录:
      | type           | new_comment   |
      | targetUsername | admin1        |
      | sourceUsername | player1       |
      | postId         | postD4        |

  # ============================================================
  # 验证非管理员评论 → 管理员仍收 new_comment
  # ============================================================

  Scenario: 非管理员评论非管理员帖子 → 管理员仍应收到 new_comment
    Given 管理员用户 "admin1" 存在
    And 管理员用户 "admin2" 存在
    And 用户 "player1" 不是管理员
    And 用户 "player2" 不是管理员
    And 帖子 "postD5" 存在，作者为 "player2"
    When 用户 "player1" 评论帖子 "postD5"，内容为 "测试管理员通知"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | comment_post  |
      | targetUsername | player2       |
      | sourceUsername | player1       |
      | postId         | postD5        |
    And gm_forum_notifications 集合中存在一条记录:
      | type           | new_comment   |
      | targetUsername | admin1        |
      | sourceUsername | player1       |
      | postId         | postD5        |
    And gm_forum_notifications 集合中存在一条记录:
      | type           | new_comment   |
      | targetUsername | admin2        |
      | sourceUsername | player1       |
      | postId         | postD5        |

  # ============================================================
  # 不误伤 — 不同 commentId 可多次通知
  # ============================================================

  Scenario: 用户多次评论同一帖 → 同一 target 可收到多条通知
    Given 管理员用户 "admin1" 存在
    And 用户 "player1" 不是管理员
    And 帖子 "postD6" 存在，作者为 "admin1"
    When 用户 "player1" 评论帖子 "postD6"，内容为 "第一条评论"
    And 用户 "player1" 再次评论帖子 "postD6"，内容为 "第二条评论"
    Then gm_forum_notifications 集合中 type 为 comment_post 且 targetUsername 为 admin1 且 sourceUsername 为 player1 的记录有 2 条
    And 两条记录的 commentPreview 不同
    And gm_forum_notifications 集合中不存在 type 为 new_comment 且 targetUsername 为 admin1 的记录

  # ============================================================
  # 回归 — 自评论/自回复不产生通知
  # ============================================================

  Scenario: 管理员评论自己的帖子不产生通知
    Given 管理员用户 "admin1" 存在
    And 帖子 "postD7" 存在，作者为 "admin1"
    When 用户 "admin1" 评论帖子 "postD7"，内容为 "自己的评论"
    Then gm_forum_notifications 集合中不存在任何 type 为 comment_post 的记录
    And gm_forum_notifications 集合中不存在任何 type 为 new_comment 的记录
    And gm_forum_notifications 集合中不存在任何 type 为 reply_comment 的记录

  Scenario: 用户回复自己的评论不产生通知
    Given 管理员用户 "admin1" 存在
    And 用户 "player1" 不是管理员
    And 帖子 "postD8" 存在，作者为 "admin1"
    And 帖子 "postD8" 有评论 "commentC"，作者为 "player1"
    When 用户 "player1" 回复评论 "commentC" (帖子 "postD8")，内容为 "自己回复自己"
    Then gm_forum_notifications 集合中不存在任何 type 为 reply_comment 且 sourceUsername 为 player1 且 targetUsername 为 player1 的记录
    And gm_forum_notifications 集合中存在一条记录:
      | type           | comment_post  |
      | targetUsername | admin1        |
      | sourceUsername | player1       |
      | postId         | postD8        |
    And gm_forum_notifications 集合中不存在 type 为 new_comment 且 targetUsername 为 admin1 的记录

  # ============================================================
  # 回归 — 订阅通知不受去重影响
  # ============================================================

  Scenario: 评论去重不影响订阅者通知
    Given 管理员用户 "admin1" 存在
    And 用户 "player1" 不是管理员
    And 帖子 "postD9" 存在，作者为 "admin1"
    And 用户 "player3" 订阅了帖子 "postD9"
    When 用户 "player1" 评论帖子 "postD9"，内容为 "订阅者也要收到"
    Then gm_forum_notifications 集合中存在一条记录:
      | type           | comment_post  |
      | targetUsername | admin1        |
      | sourceUsername | player1       |
      | postId         | postD9        |
    And gm_forum_notifications 集合中 type 为 post_subscribed_comment 且 targetUsername 为 player3 的记录存在
    And 管理员 admin1 的 comment_post 通知不重复

  # ============================================================
  # 降级 — 云函数不可用时逐条标已读
  # ============================================================

  Scenario: 云函数 gm-forum-notifications 不可用时逐条降级仍标记已读
    Given 用户 "alice" 有一条未读通知 "nFallback" 关联帖子 "postFallback"
    And 通知云函数 gm-forum-notifications 调用会抛错
    When 用户 "alice" 打开帖子 "postFallback" 触发按帖已读
    Then 通知 "nFallback" 的 isRead 应为 true
