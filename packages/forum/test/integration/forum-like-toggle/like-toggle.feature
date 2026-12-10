Feature: Forum Like Toggle Fix
  As a forum user
  I want like/unlike to work correctly as a toggle
  So that each click correctly adds or removes my like

  Background:
    Given the user "player1" is logged in

  Scenario: 未点赞 → 点赞（首次）
    Given 用户 "player1" 未点赞帖子 "postA"
    And 帖子 "postA" 的 likeCount 为 5
    When 用户 "player1" 调用 likePost("postA", "player1")
    Then likePost 返回 { liked: true, likeCount: 6 }
    And gm_forum_likes 集合中存在 { postId: "postA", username: "player1" } 的点赞记录
    And 帖子 "postA" 的 likeCount 实际为 6

  Scenario: 已点赞 → 取消点赞
    Given 用户 "player1" 已点赞帖子 "postB"
    And gm_forum_likes 集合中存在 { postId: "postB", username: "player1" } 的记录
    And 帖子 "postB" 的 likeCount 为 8
    When 用户 "player1" 调用 likePost("postB", "player1")
    Then likePost 返回 { liked: false, likeCount: 7 }
    And gm_forum_likes 集合中不存在 { postId: "postB", username: "player1" } 的记录
    And 帖子 "postB" 的 likeCount 实际为 7

  Scenario: 来回点赞（回归守卫）
    Given 用户 "player1" 未点赞帖子 "postC"
    And 帖子 "postC" 的 likeCount 为 0
    When 用户 "player1" 调用 likePost("postC", "player1") — 第一次（点赞）
    Then likePost 返回 { liked: true, likeCount: 1 }
    And 帖子 "postC" 的 likeCount 为 1
    And gm_forum_likes 集合中存在 { postId: "postC", username: "player1" } 的记录
    When 用户 "player1" 调用 likePost("postC", "player1") — 第二次（取消）
    Then likePost 返回 { liked: false, likeCount: 0 }
    And 帖子 "postC" 的 likeCount 为 0
    And gm_forum_likes 集合中不存在 { postId: "postC", username: "player1" } 的记录
    When 用户 "player1" 调用 likePost("postC", "player1") — 第三次（再点赞）
    Then likePost 返回 { liked: true, likeCount: 1 }
    And 帖子 "postC" 的 likeCount 为 1
    And gm_forum_likes 集合中存在 1 条 { postId: "postC", username: "player1" } 的记录
