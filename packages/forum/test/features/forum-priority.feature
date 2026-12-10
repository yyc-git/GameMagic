Feature: Forum Post Priority
  As a forum user or admin
  I want priority to be settable only by admins in the 建议 and bug tags
  So that important posts are more visible without non-admins self-promoting

  Background:
    Given the user "testuser" is logged in
    And tags "建议", "bug", "讨论" exist

  Scenario: 非管理员在建议分区发帖不渲染优先级入口且落库 low
    Given the user navigates to "/post/new"
    When the user selects tag "建议"
    Then the priority selector should not be rendered
    And the user submits the post
    Then the created post should have priority "low"

  Scenario: 管理员在建议分区可设置优先级为高
    Given the admin user "admin" is logged in
    Given the user navigates to "/post/new"
    When the user selects tag "建议"
    Then the priority selector should be rendered
    And the user sets priority to "high"
    And the user submits the post
    Then the created post should have priority "high"

  Scenario: 管理员在 bug 分区可设置优先级为高
    Given the admin user "admin" is logged in
    Given the user navigates to "/post/new"
    When the user selects tag "bug"
    Then the priority selector should be rendered
    And the user sets priority to "high"
    And the user submits the post
    Then the created post should have priority "high"

  Scenario: 非管理员在 bug 分区发帖不渲染优先级入口且落库 low
    Given the user navigates to "/post/new"
    When the user selects tag "bug"
    Then the priority selector should not be rendered
    And the user submits the post
    Then the created post should have priority "low"

  Scenario: 非管理员编辑建议帖不渲染优先级入口且保留原值
    Given the user is editing a "建议" post with priority "high"
    When the edit page loads
    Then the priority selector should not be rendered
    And the user submits the edit
    Then the updated post should have priority "high"

  Scenario: 非管理员把讨论帖改为建议分区时优先级回落 low
    Given the user is editing a "讨论" post with priority "high"
    When the edit page loads
    And the user selects tag "建议"
    And the user submits the edit
    Then the updated post should have priority "low"

  Scenario: 非管理员编辑 bug 帖不渲染优先级入口且保留原值
    Given the user is editing a "bug" post with priority "high"
    When the edit page loads
    Then the priority selector should not be rendered
    And the user submits the edit
    Then the updated post should have priority "high"

  Scenario: 管理员编辑建议帖可修改优先级
    Given the admin user "admin" is logged in
    Given the user is editing a "建议" post with priority "low"
    When the edit page loads
    Then the priority selector should be rendered
    And the user sets priority to "medium"
    And the user submits the edit
    Then the updated post should have priority "medium"

  Scenario: 管理员可修改任意帖子的优先级
    Given the admin user "admin" is logged in
    Given the admin is viewing a post by "testuser" with tag "建议" and priority "low"
    When the admin sets the post priority to "high"
    Then the post should have priority "high"

  Scenario: 建议分区帖子列表展示优先级标签
    Given there is a post with priority "high" in the "建议" tag
    When the user views the "建议" tag page
    Then the post card should display a priority badge

  Scenario: Bug 分区帖子列表展示优先级标签
    Given there is a post with priority "high" in the "Bug" tag
    When the user views the "Bug" tag page
    Then the post card should display a priority badge

  Scenario: 帖子详情页展示优先级标签
    Given there is a post with priority "high" in the "建议" tag
    When the user views the post detail page
    Then the detail page should display a priority badge
