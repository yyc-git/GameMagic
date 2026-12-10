Feature: Bug Status Management
  As a forum moderator or admin
  I want to toggle the open/closed status on bug posts
  So that I can mark bugs as resolved or re-open them

  Background:
    Given the user "admin1" is logged in

  Scenario: Admin toggles another user's bug post status from open to closed
    Given admin user "admin1" exists
    And user "player2" is not an admin
    And bug post "postB" exists, author is "player2", with bugStatus "open"
    When user "admin1" toggles bug status on post "postB" to "closed"
    Then gm_forum_posts collection has a post with _id "postB" and bugStatus "closed"
    And gm_forum_notifications collection exists a notification:
      | type             | bug_status_closed |
      | targetUsername   | player2            |
      | sourceUsername   | admin1             |
      | postId           | postB              |

  Scenario: Admin toggles another user's bug post status from closed to open
    Given admin user "admin1" exists
    And user "player2" is not an admin
    And bug post "postB" exists, author is "player2", with bugStatus "closed"
    When user "admin1" toggles bug status on post "postB" to "open"
    Then gm_forum_posts collection has a post with _id "postB" and bugStatus "open"
    And gm_forum_notifications collection exists a notification:
      | type             | bug_status_open |
      | targetUsername   | player2            |
      | sourceUsername   | admin1             |
      | postId           | postB              |

  Scenario: Author toggles their own bug post status - no self-notification
    Given user "player1" is not an admin
    And bug post "postC" exists, author is "player1", with bugStatus "open"
    When user "player1" toggles bug status on post "postC" to "closed"
    Then gm_forum_posts collection has a post with _id "postC" and bugStatus "closed"
    And gm_forum_notifications collection has no notification with type "bug_status_closed" and sourceUsername "player1"
