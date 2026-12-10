Feature: Forum Post Sort by sortScore
  sortScore = priorityWeight * 10^13 + createdAt 的数值排序分确保优先级
  以 high > medium > low 的顺序正确排列，同一优先级内按 createdAt 降序。

  Scenario: Create post sets sortScore correctly
    Given the forum has tag "bug"
    When I create a forum post with priority "high" and tag "bug"
    Then the post should have correct sortScore based on its priority

  Scenario: Posts sorted by sortScore for priority tags
    Given posts with different priorities exist in tag "bug"
    When I query posts with tag "bug"
    Then posts should be ordered by sortScore descending (high first)

  Scenario: Update post priority updates sortScore
    Given a forum post exists with priority "low"
    When I update the post priority to "high"
    Then the post sortScore should reflect the new priority

  Scenario: Sort persists across pagination
    Given 25 or more posts with mixed priorities exist in tag "bug"
    When I query page 1 and page 2 of posts with tag "bug"
    Then each page should be sorted by sortScore descending and pagination should have no overlap

  Scenario: Sort works with bugStatus filter
    Given posts with mixed priorities and different bugStatuses exist in tag "bug"
    When I query posts with tag "bug" and bugStatus "open"
    Then results should be sorted by sortScore descending and only show "open" posts

  Scenario: Sort works with suggestionStatus filter
    Given posts with mixed priorities and different suggestionStatuses exist in tag "建议"
    When I query posts with tag "建议" and suggestionStatus "adopted"
    Then results should be sorted by sortScore descending and only show "adopted" posts
