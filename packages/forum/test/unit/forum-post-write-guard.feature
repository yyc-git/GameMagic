Feature: 论坛写入守卫 — 无效标签拒写与频率限制
  发帖/编辑必须使用真实存在的 tagId；同一用户 10 分钟内最多发 2 帖、评论 5 条；
  幂等命中的重复提交不占配额。

  Scenario: 发帖使用不存在的 tagId 时拒绝写入
    Given 帖子标签 "bug" 可用
    And 当前用户 "alice"
    And 当前时间为 "2026-12-04T00:00:00.000Z"
    When 用户 "alice" 使用不存在的标签 "tag_missing" 提交标题 "崩溃" 正文 "闪退"
    Then 发帖应抛出错误且消息包含 "tag_missing"
    And 数据库中应有 0 条帖子

  Scenario: 编辑改成不存在的 tagId 时拒绝写入
    Given 帖子标签 "bug" 可用
    And 当前用户 "alice"
    And 当前时间为 "2026-12-04T00:00:00.000Z"
    And 库中已有一条作者 "alice" 标签 "bug" 的帖子
    When 编辑该帖改成不存在的标签 "tag_missing"
    Then 编辑应抛出错误且消息包含 "tag_missing"
    And 该帖的 tagName 仍为 "bug"

  Scenario: 10 分钟内第 3 个帖子被拒
    Given 帖子标签 "bug" 可用
    And 当前用户 "alice"
    And 当前时间为 "2026-12-04T00:00:00.000Z"
    When 用户 "alice" 在 1 分钟提交标题 "帖A" 正文 "内容A"
    And 用户 "alice" 在 2 分钟提交标题 "帖B" 正文 "内容B"
    And 用户 "alice" 在 3 分钟提交标题 "帖C" 正文 "内容C"
    Then 第 3 次发帖应被限流拒绝
    And 数据库中应有 2 条帖子

  Scenario: 超过 10 分钟后允许发第 3 个帖子
    Given 帖子标签 "bug" 可用
    And 当前用户 "alice"
    And 当前时间为 "2026-12-04T00:00:00.000Z"
    When 用户 "alice" 在 1 分钟提交标题 "帖A" 正文 "内容A"
    And 用户 "alice" 在 2 分钟提交标题 "帖B" 正文 "内容B"
    And 用户 "alice" 在 11 分钟提交标题 "帖C" 正文 "内容C"
    Then 数据库中应有 3 条帖子

  Scenario: 10 分钟内第 6 条评论被拒
    Given 帖子标签 "bug" 可用
    And 当前用户 "alice"
    And 当前时间为 "2026-12-04T00:00:00.000Z"
    And 库中已有一条作者 "bob" 标签 "bug" 的帖子
    And 用户 "alice" 已在该帖下 5 条评论
    When 用户 "alice" 在该帖下发第 6 条评论 "第6条"
    Then 评论应被限流拒绝
    And 数据库中应有 5 条评论

  Scenario: 幂等命中的重复提交不占配额
    Given 帖子标签 "bug" 可用
    And 当前用户 "alice"
    And 当前时间为 "2026-12-04T00:00:00.000Z"
    When 用户 "alice" 在 1 分钟提交标题 "帖A" 正文 "内容A"
    And 用户 "alice" 在 2 分钟提交标题 "帖B" 正文 "内容B"
    And 用户 "alice" 在 3 分钟再次提交标题 "帖A" 正文 "内容A"
    Then 该重复提交返回与第一次相同的 _id
    And 数据库中应有 2 条帖子
    When 用户 "alice" 在 4 分钟提交标题 "帖C" 正文 "内容C"
    Then 第 4 次提交应被限流拒绝
    And 库中帖子总数仍为 2 条
