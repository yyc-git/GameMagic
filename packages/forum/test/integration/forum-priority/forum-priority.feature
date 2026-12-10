Feature: Forum Post Priority Integration
  As a forum user or admin
  I want priority normalization and sortScore ordering to be deterministic
  So that important posts are more visible

  Background:
    Given the forum has tags "建议", "bug", "讨论"

  Scenario: 新帖默认 priority='low'
    Given I am logged in as "testuser"
    When I create a new post with tag "建议"
    Then the post should have priority "low"

  Scenario: 非管理员发 bug 帖优先级被归一为 low
    Given I am logged in as "testuser"
    When I create a new post with tag "bug" and priority "high"
    Then the post should have priority "low"

  Scenario: 非管理员发建议帖优先级被归一为 low
    Given I am logged in as "testuser"
    When I create a new post with tag "建议" and priority "high"
    Then the post should have priority "low"

  Scenario: 管理员发建议帖可设置 priority "high"
    Given I am logged in as "admin"
    When I create a new post with tag "建议" and priority "high"
    Then the post should have priority "high"

  Scenario: 非管理员编辑建议帖不能覆盖管理员设过的原值
    Given I am logged in as "testuser"
    And there is a post by "admin" with tag "建议" and priority "high"
    When I update the post priority to "medium"
    Then the post should have priority "high"

  Scenario: 非管理员把讨论帖改为建议时优先级回落 low
    Given I am logged in as "testuser"
    And there is a post by "testuser" with tag "讨论" and priority "high"
    When I update the post tag to "建议" and priority to "high"
    Then the post should have priority "low"

  Scenario: 管理员可修改任意帖子的优先级
    Given I am logged in as "admin"
    And there is a post by "testuser" with tag "建议" and priority "low"
    When I update the post priority to "high" as admin
    Then the post should have priority "high"

  Scenario: 建议分区帖子按优先级排序
    Given there are posts in the "建议" tag with priorities "high", "medium", "low"
    When I get the post list for "建议" tag
    Then posts should be ordered by priority descending (high first)
    And posts with same priority should be ordered by createdAt descending

  Scenario: Bug 分区帖子按优先级排序
    Given there are posts in the "bug" tag with priorities "high", "medium", "low"
    When I get the post list for "bug" tag
    Then posts should be ordered by priority descending (high first)

  Scenario: 其他分区不受优先级影响
    Given there are posts in the "讨论" tag with priority set
    When I get the post list for "讨论" tag
    Then the priority field should not affect the sort order

  Scenario: 现有帖子补上默认低优先级
    Given there are existing posts in "建议" and "bug" tags without priority
    When the migration runs
    Then those posts should have priority "low"

  Scenario: 非管理员编辑建议帖未传优先级时保留原值
    Given I am logged in as "testuser"
    And there is a post by "admin" with tag "建议" and priority "high"
    When I update the post without changing priority
    Then the post should have priority "high"

  Scenario: 非管理员直调 setPostPriority 不能改动受控分区优先级
    Given there is a post by "admin" with tag "建议" and priority "high"
    When non-admin calls setPostPriority with "low"
    Then the post should have priority "high"

  Scenario: 管理员调用 setPostPriority 写入优先级并同步 sortScore
    Given there is a post by "testuser" with tag "建议" and priority "low"
    When admin calls setPostPriority with "medium"
    Then the post should have priority "medium"
    And the stored sortScore should match priority "medium"
