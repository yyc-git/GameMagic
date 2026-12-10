Feature: 论坛讨论分区帖子状态（开放中 / 已关闭）
  作为论坛发帖人或管理员
  我希望讨论分区的帖子有「开放中 / 已关闭」状态
  以便标记讨论是否还在进行，同时不影响评论

  Background:
    Given 论坛测试环境已就绪

  # 覆盖需求 1：新建讨论帖默认开放中；非讨论分区不写该字段
  Scenario: 新建讨论分区帖子默认写入开放中
    Given 用户 "player1" 已登录
    And 标签 "讨论" 存在
    When 用户 "player1" 在标签 "讨论" 下创建帖子 "postD"
    Then 帖子 "postD" 的 discussionStatus 为 "open"
    And 帖子 "postD" 的 tagName 为 "讨论"

  Scenario: 新建非讨论分区帖子不写入讨论状态字段
    Given 用户 "player1" 已登录
    And 标签 "攻略" 存在
    When 用户 "player1" 在标签 "攻略" 下创建帖子 "postG"
    Then 帖子 "postG" 不存在 discussionStatus 字段

  # 覆盖需求 2：存量帖字段缺失 / undefined 视为开放中
  Scenario: 存量讨论帖缺少状态字段时归一为开放中
    Given 标签 "讨论" 存在
    And 存量讨论帖 "postLegacy" 没有 discussionStatus 字段
    When 解析帖子 "postLegacy" 的讨论状态
    Then 解析结果为 "open"

  Scenario: 状态字段为 undefined 时归一为开放中
    Given 讨论帖 "postUndefined" 的 discussionStatus 为 undefined
    When 解析帖子 "postUndefined" 的讨论状态
    Then 解析结果为 "open"

  # 覆盖需求 3：作者关自己的帖，不写 lastEditedBy、不发通知
  Scenario: 作者关闭自己的讨论帖不发通知且不记录最后编辑者
    Given 用户 "player1" 已登录
    And 讨论帖 "postA" 存在，作者是 "player1"，discussionStatus 为 "open"
    When 用户 "player1" 把帖子 "postA" 的讨论状态切换为 "closed"
    Then 帖子 "postA" 的 discussionStatus 为 "closed"
    And 帖子 "postA" 没有 lastEditedBy 字段
    And gm_forum_notifications 中不存在 type 为 "discussion_status_closed" 且 sourceUsername 为 "player1" 的通知

  # 覆盖需求 4：作者重新开放
  Scenario: 作者重新开放自己的讨论帖
    Given 用户 "player1" 已登录
    And 讨论帖 "postA2" 存在，作者是 "player1"，discussionStatus 为 "closed"
    When 用户 "player1" 把帖子 "postA2" 的讨论状态切换为 "open"
    Then 帖子 "postA2" 的 discussionStatus 为 "open"

  # 覆盖需求 5：管理员关他人帖 → lastEditedBy + 通知
  Scenario: 管理员关闭他人讨论帖并通知作者
    Given 管理员 "admin" 已登录
    And 讨论帖 "postB" 存在，作者是 "player2"，discussionStatus 为 "open"
    When 管理员 "admin" 把帖子 "postB" 的讨论状态切换为 "closed"
    Then 帖子 "postB" 的 discussionStatus 为 "closed"
    And 帖子 "postB" 的 lastEditedBy 为 "admin"
    And gm_forum_notifications 中存在一条通知:
      | type                     | discussion_status_closed |
      | targetUsername           | player2                  |
      | sourceUsername           | admin                    |
      | postId                   | postB                    |

  # 覆盖需求 6：数据层守卫
  Scenario: 非作者非管理员不能修改讨论状态
    Given 用户 "intruder" 已登录且不是管理员
    And 讨论帖 "postC" 存在，作者是 "player2"，discussionStatus 为 "open"
    When 用户 "intruder" 把帖子 "postC" 的讨论状态切换为 "closed"
    Then 帖子 "postC" 的 discussionStatus 仍为 "open"
    And gm_forum_notifications 中不存在 type 为 "discussion_status_closed" 的通知

  # 覆盖需求 7：列表卡片标签（UI）
  Scenario: 列表卡片按分区显示讨论状态标签
    Given 讨论帖 "postOpen" 的 discussionStatus 为 "open"
    And 讨论帖 "postClosed" 的 discussionStatus 为 "closed"
    And 攻略帖 "postGuide" 存在
    When 渲染帖子卡片列表
    Then 卡片 "postOpen" 显示讨论状态标签 "开放中"
    And 卡片 "postClosed" 显示讨论状态标签 "已关闭"
    And 卡片 "postGuide" 不显示讨论状态标签

  # 覆盖需求 8：分区筛选 UI 接线
  Scenario: 讨论分区渲染状态筛选并传递正确查询参数
    Given 标签 "讨论" 存在
    When 用户打开讨论分区页面
    Then 页面渲染讨论状态筛选选项 "全部"、"开放中"、"已关闭"
    When 用户在讨论分区选择筛选 "开放中"
    Then getPostList 收到 discussionStatus 为 "open"
    When 用户选择筛选 "已关闭"
    Then getPostList 收到 discussionStatus 为 "closed"
    When 用户选择筛选 "全部"
    Then getPostList 未收到 discussionStatus 参数

  # 覆盖需求 8：筛选数据层语义（存量缺字段命中开放中）
  Scenario: 按开放中筛选时包含缺少状态字段的存量讨论帖
    Given 标签 "讨论" 存在
    And 讨论帖 "postOpen" 的 discussionStatus 为 "open"
    And 存量讨论帖 "postLegacy" 没有 discussionStatus 字段
    And 讨论帖 "postClosed" 的 discussionStatus 为 "closed"
    When 使用 discussionStatus "open" 查询讨论分区帖子
    Then 查询结果包含 "postOpen" 和 "postLegacy"
    And 查询结果不包含 "postClosed"
    When 使用 discussionStatus "closed" 查询讨论分区帖子
    Then 查询结果只包含 "postClosed"

  # 覆盖需求 9：首页只统计开放中的讨论
  Scenario: 首页讨论分区计数只统计开放中的讨论
    Given 标签 "讨论" 存在
    And 讨论分区共有 3 篇帖子，其中 2 篇已关闭
    When 获取全部分区标签计数
    Then 讨论分区的 postCount 为 1
    And 统计讨论分区计数的查询条件包含 discussionStatus 为 neq('closed')

  # 覆盖需求 10：通知 5 处同步最易漏点
  Scenario: 讨论状态通知的文案与图标不为空
    Given 通知类型 "discussion_status_open" 与 "discussion_status_closed" 已注册
    When 渲染类型为 "discussion_status_closed" 的通知
    Then 通知文案包含来源用户名且不为空
    And 类型为 "discussion_status_open" 的通知图标不为空

  # 覆盖 P-01：updatePost 的分区门控
  Scenario: 讨论帖改到非讨论分区时不写入讨论状态
    Given 用户 "player1" 已登录
    And 标签 "攻略" 存在
    And 讨论帖 "postMove" 存在，作者是 "player1"，discussionStatus 为 "open"
    When 用户 "player1" 把帖子 "postMove" 编辑到标签 "攻略" 并携带 discussionStatus "closed"
    Then 帖子 "postMove" 的 tagName 为 "攻略"
    And 帖子 "postMove" 的 discussionStatus 仍为 "open"

  # 覆盖 P-06：非讨论帖编辑页不渲染讨论状态控件
  Scenario: 非讨论帖的编辑页不渲染讨论状态控件
    When 以标签 "攻略" 和 showDiscussionStatus "false" 渲染论坛编辑器
    Then 论坛编辑器不渲染讨论状态控件

  # 覆盖 P-06：讨论帖编辑页渲染讨论状态控件
  Scenario: 讨论帖的编辑页渲染讨论状态控件
    When 以标签 "讨论" 和 showDiscussionStatus "true" 渲染论坛编辑器
    Then 论坛编辑器渲染讨论状态控件
