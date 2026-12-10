Feature: Suggestion In-Progress Status
  As a forum moderator or admin
  I want to mark suggestion posts as in-progress
  So that I can indicate suggestions being actively worked on

  Background:
    Given the user "admin1" is logged in

  Scenario: Admin sets another user's suggestion post to in-progress
    Given admin user "admin1" exists
    And user "player2" is not an admin
    And suggestion post "postS1" exists, author is "player2", with suggestionStatus "adopted"
    When user "admin1" sets suggestion status on post "postS1" to "in-progress"
    Then gm_forum_posts collection has a post with _id "postS1" and suggestionStatus "in-progress"

  Scenario: Admin sets suggestion post to in-progress, author is notified
    Given admin user "admin1" exists
    And user "player2" is not an admin
    And suggestion post "postS2" exists, author is "player2", with suggestionStatus "rejected"
    When user "admin1" sets suggestion status on post "postS2" to "in-progress"
    Then gm_forum_notifications collection exists a notification:
      | type             | suggestion_status_in_progress |
      | targetUsername   | player2                        |
      | sourceUsername   | admin1                         |
      | postId           | postS2                         |

  Scenario: Author sets their own suggestion post to in-progress - no self-notification
    Given user "player2" is not an admin
    And suggestion post "postS3" exists, author is "player2", with suggestionStatus "null"
    When user "player2" sets suggestion status on post "postS3" to "in-progress"
    Then gm_forum_posts collection has a post with _id "postS3" and suggestionStatus "in-progress"
    And gm_forum_notifications collection has no notification with type "suggestion_status_in_progress" and sourceUsername "player2"
