Feature: Bug status expansion
  As a forum admin
  I want to set bug posts to not-exist, cannot-reproduce, unclear, or not-a-bug
  So that I can manage bug lifecycle more precisely

  Scenario: Admin sets bug status to not-exist and notifies the author
    Given user "player2" exists with role "user"
    And bug post "postB" exists, author is "player2", with bugStatus "open"
    When user "admin1" sets bug status on post "postB" to "not-exist"
    Then gm_forum_posts collection has a post with _id "postB" and bugStatus "not-exist"
    And gm_forum_notifications collection has a notification with type "bug_status_not_exist" and targetUsername "player2"

  Scenario: Admin sets bug status to cannot-reproduce and notifies the author
    Given user "player2" exists with role "user"
    And bug post "postB" exists, author is "player2", with bugStatus "open"
    When user "admin1" sets bug status on post "postB" to "cannot-reproduce"
    Then gm_forum_posts collection has a post with _id "postB" and bugStatus "cannot-reproduce"
    And gm_forum_notifications collection has a notification with type "bug_status_cannot_reproduce" and targetUsername "player2"

  Scenario: Admin sets bug status to unclear and notifies the author
    Given user "player2" exists with role "user"
    And bug post "postB" exists, author is "player2", with bugStatus "open"
    When user "admin1" sets bug status on post "postB" to "unclear"
    Then gm_forum_posts collection has a post with _id "postB" and bugStatus "unclear"
    And gm_forum_notifications collection has a notification with type "bug_status_unclear" and targetUsername "player2"

  Scenario: Admin sets bug status to not-a-bug and notifies the author
    Given user "player2" exists with role "user"
    And bug post "postB" exists, author is "player2", with bugStatus "open"
    When user "admin1" sets bug status on post "postB" to "not-a-bug"
    Then gm_forum_posts collection has a post with _id "postB" and bugStatus "not-a-bug"
    And gm_forum_notifications collection has a notification with type "bug_status_not_a_bug" and targetUsername "player2"
