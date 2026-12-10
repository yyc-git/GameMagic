Feature: Post read status
  As a forum admin
  I want player bug and suggestion posts to show an unread-by-admin status
  So that I know which posts still need my review

  Scenario: Player creates a bug post marked as unread by admin
    Given tag "tag-bug" exists with name "bug"
    And user "player1" exists with role "user"
    When user "player1" creates a post with tagId "tag-bug"
    Then the created post has readByAdmin false

  Scenario: Player creates a suggestion post marked as unread by admin
    Given tag "tag-suggestion" exists with name "建议"
    And user "player1" exists with role "user"
    When user "player1" creates a post with tagId "tag-suggestion"
    Then the created post has readByAdmin false

  Scenario: Player creates a discussion post without read status
    Given tag "tag-discussion" exists with name "讨论"
    And user "player1" exists with role "user"
    When user "player1" creates a post with tagId "tag-discussion"
    Then the created post has no readByAdmin field

  Scenario: Admin creates a bug post without read status
    Given tag "tag-bug" exists with name "bug"
    And user "admin" exists with role "admin"
    When user "admin" creates a post with tagId "tag-bug"
    Then the created post has no readByAdmin field

  Scenario: Admin reads a player post and it becomes read
    Given a post "post1" exists with authorName "player1" and readByAdmin false
    When user "admin" marks post "post1" as read by admin
    Then gm_forum_posts collection has a post with _id "post1" and readByAdmin true
