Feature: Last editor marker
  As a forum user
  I want to see when a post was edited by someone other than the author
  So that I know who last modified the content

  Scenario: Non-author edits a post and lastEditedBy is recorded
    Given a post "post1" exists with authorName "player1"
    When user "admin1" edits post "post1"
    Then gm_forum_posts collection has a post with _id "post1" and lastEditedBy "admin1"

  Scenario: Author edits their own post and lastEditedBy records the author
    Given a post "post1" exists with authorName "player1"
    When user "player1" edits post "post1"
    Then gm_forum_posts collection has a post with _id "post1" and lastEditedBy "player1"
