Feature: Pinned Posts on All Sort Tabs
  As a forum visitor
  I want pinned posts to always appear at the top of the post list
  Regardless of which sort tab I am viewing
  So that important announcements are always visible

  Background:
    Given the forum has pre-populated data
    And tags "公告", "讨论" exist
    And there are 3 pinned posts:
      | _id       | title              | isPinned | isEssence | viewCount | likeCount | createdAt |
      | pinned1   | Pin A - Hot Post   | true     | false     | 1000      | 5         | 100       |
      | pinned2   | Pin B - Popular    | true     | false     | 500       | 50        | 200       |
      | pinned3   | Pin C - Essence    | true     | true      | 800       | 30        | 300       |
    And there are 15 normal (non-pinned) posts with varying viewCount, likeCount, and isEssence values

  # ===================================================================
  # Bug fix: pinned-tabs-dual-query (2026-07-26)
  # Hot Tab — 置顶帖按 viewCount 排序
  # ===================================================================
  Scenario: Hot tab shows pinned posts sorted by viewCount at the top
    Given the user navigates to the homepage
    When the user selects the "hot" tab
    Then the first 3 posts in the list should have _id "pinned1", "pinned3", "pinned2" (in order)
    And the 4th post onwards should all have isPinned false
    And every post with isPinned true should appear before all posts with isPinned false
    And the total count shown by pagination should NOT include pinned posts

  # ===================================================================
  # Bug fix: pinned-tabs-dual-query (2026-07-26)
  # Likes Tab — 置顶帖按 likeCount 排序
  # ===================================================================
  Scenario: Likes tab shows pinned posts sorted by likeCount at the top
    Given the user navigates to the homepage
    When the user selects the "likes" tab
    Then the first 3 posts in the list should have _id "pinned2", "pinned3", "pinned1" (in order)
    And every post with isPinned true should appear before all posts with isPinned false
    And the total count shown by pagination should NOT include pinned posts

  # ===================================================================
  # Bug fix: pinned-tabs-dual-query (2026-07-26)
  # Essence Tab — 置顶帖按 createdAt 排序，不要求 isEssence
  # ===================================================================
  Scenario: Essence tab shows all pinned posts at top regardless of isEssence status
    Given the user navigates to the homepage
    When the user selects the "essence" tab
    Then the first 3 posts in the list should have _id "pinned1", "pinned2", "pinned3" (in order by createdAt ascending)
    And every post with isPinned true should appear before all posts with isPinned false
    And posts after the pinned posts should all have isEssence true
    And the total count shown by pagination should NOT include pinned posts

  # ===================================================================
  # Bug fix: pinned-tabs-dual-query (2026-07-26)
  # 去重 — 置顶帖同时满足 tab 筛选条件时不重复出现
  # ===================================================================
  Scenario: Pinned posts that also satisfy tab filter conditions are not duplicated
    Given the user navigates to the homepage
    When the user selects the "essence" tab
    Then none of the pinned posts (pinned1, pinned2, pinned3) should appear more than once in the list
    And the post "pinned3" (which is both pinned and essence) should appear exactly once
    And the posts "pinned1" and "pinned2" (pinned but NOT essence) should appear exactly once

  # ===================================================================
  # Bug fix: pinned-tabs-dual-query (2026-07-26)
  # 分页 — 置顶帖不计入分页计数
  # ===================================================================
  Scenario: Pinned posts do not count toward pagination on any tab
    Given there are 3 pinned posts and 20 normal posts
    And the page size is 10
    When the user navigates to the homepage and selects the "hot" tab
    Then the first page should display all 3 pinned posts at the top
    And the first page should display 10 normal posts after the pinned posts
    And the pagination should show 2 pages total (20 normal posts / 10 per page)
    And the pagination should NOT show 3 pages

  # ===================================================================
  # Bug fix: pinned-tabs-dual-query (2026-07-26)
  # 无置顶帖 — 降级正常展示
  # ===================================================================
  Scenario: No pinned posts exist — tabs display normally
    Given there are no pinned posts in the database
    And there are 15 normal posts
    When the user navigates to the homepage and selects the "hot" tab
    Then all posts should have isPinned false
    And the post list should display normally without any pinned section
    And pagination should work correctly for the normal posts
