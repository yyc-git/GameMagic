Feature: Forum Moderation
  As a moderator or admin
  I want to pin and mark posts as essence
  So that I can highlight important content

  Background:
    Given a moderator "admin" is logged in
    And a regular user "player1" is logged in
    And a post "post456" exists authored by "player1"

  Scenario: Moderator pins a post
    Given the moderator "admin" views the post detail for "post456"
    When "admin" clicks "Pin Post"
    Then the post isPinned should become true
    And the post should appear at the top of the post list on the homepage
    And a "Pinned" badge should be displayed on the post card
    And clicking "Unpin Post" should revert isPinned to false

  Scenario: Moderator marks post as essence
    Given the moderator "admin" views the post detail for "post456"
    When "admin" clicks "Mark as Essence"
    Then the post isEssence should become true
    And an "Essence" badge should be displayed on the post
    And clicking "Remove Essence" should revert isEssence to false

  Scenario: Multiple pinned posts sort by last reply
    Given 3 pinned posts exist with different lastReplyAt timestamps
    When the user views the homepage
    Then all 3 pinned posts should appear at the top
    And they should be sorted by lastReplyAt descending

  Scenario: Regular user cannot pin or mark essence
    Given the regular user "player1" views "post456"
    Then the "Pin Post" button should not be visible
    And the "Mark as Essence" button should not be visible
    And "player1" can still view the post normally

  Scenario: Pinned + essence post has both badges
    Given a post is both pinned and marked as essence
    When any user views the post
    Then both "Pinned" and "Essence" badges should be displayed
    And in the post list, the essence badge should also be visible on the card

  Scenario: Regular user cannot delete other user post
    Given the regular user "player1" views "post456" authored by "otherUser"
    When "player1" inspects the page
    Then the "Delete" button should not be visible
    And the "Edit" button should not be visible

  Scenario: Admin can delete any user post
    Given a moderator "admin" is logged in
    And a post "post456" exists authored by "player1"
    When "admin" views the post detail for "post456"
    Then the "Delete" button should be visible
    And the "Pin Post" and "Mark as Essence" buttons should be visible
