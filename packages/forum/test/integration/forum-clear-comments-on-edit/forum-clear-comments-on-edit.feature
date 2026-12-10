Feature: Clear comments on edit
  As a forum admin
  I want a post-level switch that automatically removes all comments whenever the post is edited
  So that stale comments can be purged on the next edit

  Scenario: Post created with clearCommentsOnEdit true deletes comments on edit
    Given post "p1" is created by "admin1" with clearCommentsOnEdit true
    And a comment is added to post "p1" by "player1"
    When user "admin1" edits post "p1" without changing clearCommentsOnEdit
    Then gm_forum_comments collection has 0 comments for post "p1"

  Scenario: Post created with clearCommentsOnEdit false keeps comments on edit
    Given post "p2" is created by "admin1" with clearCommentsOnEdit false
    And a comment is added to post "p2" by "player1"
    When user "admin1" edits post "p2" without changing clearCommentsOnEdit
    Then gm_forum_comments collection has 1 comment for post "p2"

  Scenario: Toggling clearCommentsOnEdit from false to true deletes comments on edit
    Given post "p3" is created by "admin1" with clearCommentsOnEdit false
    And a comment is added to post "p3" by "player1"
    When user "admin1" edits post "p3" and sets clearCommentsOnEdit to true
    Then gm_forum_comments collection has 0 comments for post "p3"

  Scenario: Toggling clearCommentsOnEdit from true to false keeps comments on edit
    Given post "p4" is created by "admin1" with clearCommentsOnEdit true
    And a comment is added to post "p4" by "player1"
    When user "admin1" edits post "p4" and sets clearCommentsOnEdit to false
    Then gm_forum_comments collection has 1 comment for post "p4"
