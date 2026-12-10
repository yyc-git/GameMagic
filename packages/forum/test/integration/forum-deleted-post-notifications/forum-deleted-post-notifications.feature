Feature: 论坛通知不展示已删除帖子的通知
  作为论坛用户和管理员
  我希望通知列表、未读红点和邮件都只包含仍然存在的帖子的通知
  以免逐条点开都遇到「加载失败」

  # ===== 族 B：前端读取（getNotifications / getUnreadCount）=====

  Scenario: 未读且帖子存在的通知在未读列表中可见
    Given 通知 "n_live" 类型 "new_comment" 目标用户 "alice" 帖子 "post_live" 未读
    And 帖子 "post_live" 存在
    When 用户 "alice" 请求第 1 页通知且只取未读
    Then 返回通知包含 "n_live" 且总数为 1

  Scenario: 未读但帖子已删的通知不出现在列表
    Given 通知 "n_dead" 类型 "new_comment" 目标用户 "alice" 帖子 "post_dead" 未读
    And 帖子 "post_dead" 不存在
    When 用户 "alice" 请求第 1 页通知且只取未读
    Then 返回通知不包含 "n_dead"

  Scenario: 已读但帖子已删的通知不出现在全部列表
    Given 通知 "n_dead_read" 类型 "like_post" 目标用户 "alice" 帖子 "post_dead" 已读
    And 帖子 "post_dead" 不存在
    When 用户 "alice" 请求第 1 页通知
    Then 返回通知不包含 "n_dead_read"

  Scenario: 无 postId 的通知照常显示
    Given 通知 "n_system" 类型 "producer_read_post" 目标用户 "alice" 无帖子 未读
    When 用户 "alice" 请求第 1 页通知
    Then 返回通知包含 "n_system"

  Scenario: 过滤后总数保持数据库原始计数
    Given 用户 "alice" 有 3 条通知
    And 其中 1 条通知的帖子 "post_dead" 不存在
    When 用户 "alice" 请求第 1 页通知且每页 20 条
    Then 返回通知条数为 2 且总数为 3

  Scenario: 帖子查询失败时整页原样返回
    Given 用户 "alice" 有 2 条通知且当前页通知的帖子查询将失败
    When 用户 "alice" 请求第 1 页通知且每页 20 条
    Then 返回通知条数为 2

  Scenario: 当页不足时向前补偿且不返回已删帖通知
    Given 用户 "alice" 有 40 条通知且最新的 5 条帖子 "post_dead" 不存在
    When 用户 "alice" 请求第 1 页通知且每页 20 条
    Then 返回通知条数为 20 且不包含已删帖通知

  Scenario: 未读计数排除已删帖子的通知
    Given 通知 "n_live_unread" 类型 "new_comment" 目标用户 "alice" 帖子 "post_live" 未读
    And 通知 "n_dead_unread" 类型 "new_comment" 目标用户 "alice" 帖子 "post_dead" 未读
    And 帖子 "post_live" 存在
    And 帖子 "post_dead" 不存在
    When 计算用户 "alice" 的未读通知数
    Then 未读数为 1

  Scenario: 未读计数在帖子查询失败时回退原始值
    Given 用户 "alice" 有 2 条未读通知且帖子查询将失败
    When 计算用户 "alice" 的未读通知数
    Then 未读数为 2

  Scenario: 未读候选超过扫描上限时回退原始值
    Given 用户 "alice" 有 501 条未读通知且其中 1 条帖子 "post_dead" 不存在
    When 计算用户 "alice" 的未读通知数
    Then 未读数为 501

  Scenario: 未读计数不把无 postId 的通知过滤掉
    Given 通知 "n_system" 类型 "producer_read_post" 目标用户 "alice" 无帖子 未读
    When 计算用户 "alice" 的未读通知数
    Then 未读数为 1

  # ===== 族 D + 族 A：删帖清理与删帖告知写入 =====

  Scenario: 删帖时按 postId 调用清理云函数并删除既有通知
    Given 帖子 "post_dead" 存在且作者为 "alice"
    And 存在携带帖子 "post_dead" 的通知 "n_comment"
    When 管理员 "mod" 删除帖子 "post_dead"
    Then 云函数 gm-forum-notifications 收到 deleteByPost 且 postId 为 "post_dead"
    And 通知 "n_comment" 被删除

  Scenario: 删帖告知保留为无 postId 通知
    Given 帖子 "post_dead" 存在且作者为 "alice"
    And 用户 "root" 是管理员
    And 用户 "bob" 订阅了帖子 "post_dead"
    When 管理员 "mod" 删除帖子 "post_dead"
    Then 存在类型为 "delete_post" 的通知且 postId 为空串
    And 存在类型为 "admin_delete_post" 的通知且 postId 为空串
    And 存在类型为 "post_subscribed_delete" 的通知且 postId 为空串

  Scenario: 清理云函数失败不影响删帖主流程
    Given 帖子 "post_dead" 存在且作者为 "alice"
    And 通知清理云函数将失败
    When 管理员 "mod" 删除帖子 "post_dead"
    Then 删除结果成功
    And 帖子 "post_dead" 在帖子表中不存在

  Scenario: 无 postId 的通知不会被清理
    Given 帖子 "post_dead" 存在且作者为 "alice"
    And 存在无 postId 的通知 "n_system"
    When 管理员 "mod" 删除帖子 "post_dead"
    Then 通知 "n_system" 仍然存在

  Scenario: 删帖后通知列表不再展示该帖通知
    Given 帖子 "post_dead" 存在且作者为 "alice"
    And 存在携带帖子 "post_dead" 的通知 "n_comment"
    When 管理员 "mod" 删除帖子 "post_dead"
    And 用户 "alice" 请求第 1 页通知
    Then 返回通知不包含 "n_comment"

  # ===== 族 E：存量识别与清理脚本 =====

  Scenario: 存量死通知可被只读统计
    Given 存量数据有 4 条带 postId 的通知且其中 2 条帖子不存在
    And 存量数据有 1 条无 postId 的通知
    When 运行只读死通知扫描
    Then 死通知数为 2 且跳过无 postId 数为 1

  Scenario: 存量清理脚本幂等
    Given 存量数据有 2 条死通知
    When 运行死通知清理两次
    Then 第一次删除 2 条且第二次删除 0 条

  Scenario: delete_post 告知点击不跳转且标记本条已读
    Given 用户 "alice" 有一条通知 "n_delete" 类型 "delete_post" 且 postId 为空
    When 用户点击通知 "n_delete"
    Then 点击动作不跳转且标记已读 id 为 "n_delete"
    And 通知 "n_delete" 的 isRead 为 true

  Scenario: admin_delete_post 告知点击不跳转且标记本条已读
    Given 用户 "alice" 有一条通知 "n_admin_delete" 类型 "admin_delete_post" 且 postId 为空
    When 用户点击通知 "n_admin_delete"
    Then 点击动作不跳转且标记已读 id 为 "n_admin_delete"
    And 通知 "n_admin_delete" 的 isRead 为 true

  Scenario: post_subscribed_delete 告知点击不跳转且标记本条已读
    Given 用户 "alice" 有一条通知 "n_sub_delete" 类型 "post_subscribed_delete" 且 postId 为空
    When 用户点击通知 "n_sub_delete"
    Then 点击动作不跳转且标记已读 id 为 "n_sub_delete"
    And 通知 "n_sub_delete" 的 isRead 为 true

  Scenario: 普通帖级通知点击跳转并标记整帖已读
    Given 用户 "alice" 有一条通知 "n_comment" 类型 "new_comment" 且 postId 为 "post_live"
    When 用户点击通知 "n_comment"
    Then 点击动作跳转并标记整帖已读

  Scenario: 第 2 页与第 1 页无重复且不缺项
    Given 用户 "alice" 有 60 条通知且第 11 到 15 条的帖子不存在
    When 用户 "alice" 请求第 1 页和第 2 页通知且每页 20 条
    Then 两页合计 40 条通知的 _id 无重复且按存活顺序不缺项

  Scenario: 云函数清理与本地兜底同时失败时删帖仍成功
    Given 帖子 "post_dead" 存在且作者为 "alice"
    And 通知 "n_comment" 携带帖子 "post_dead"
    And 清理云函数与本地兜底都将失败
    When 管理员 "mod" 删除帖子 "post_dead"
    Then 删除帖子操作正常 resolve、帖子 "post_dead" 已不存在且通知 "n_comment" 仍在

  Scenario: 120 条同帖通知可被本地兜底分批清理完
    Given 帖子 "post_bulk" 存在且作者为 "alice"
    And 存在 120 条携带帖子 "post_bulk" 的通知
    And 云函数清理将失败
    When 管理员 "mod" 删除帖子 "post_bulk"
    Then 携带帖子 "post_bulk" 的通知剩余 0 条

  Scenario: 未读候选超过扫描上限时按已扫描死通知数保守回退
    Given 用户 "alice" 有 600 条未读通知且最新 50 条帖子不存在
    When 计算用户 "alice" 的未读通知数
    Then 未读数为 550

  Scenario: post_subscribed_delete 有专属图标与文案
    When 查询 "post_subscribed_delete" 的图标与文案
    Then "post_subscribed_delete" 的图标为删除类图标且文案与其它类型不同

  Scenario: 真实云函数按 postId 分批删除并返回条数
    Given 数据库中有 120 条携带帖子 "cf_post" 的通知
    When 调用真实云函数 deleteByPost 删除 "cf_post"
    Then 云函数返回 deleted 为 120 且剩余 0 条

  Scenario: postId 为 null 或 undefined 按非帖级通知处理
    Given 用户 "alice" 的通知 "n_null" 的 postId 为 null
    And 用户 "alice" 的通知 "n_undefined" 的 postId 为 undefined
    When 用户 "alice" 请求第 1 页通知
    Then 返回通知包含 "n_null" 和 "n_undefined"
    And 点击 "n_null" 不跳转且标记已读

  Scenario: 整页全为死通知时返回空列表且 total 保持原始值
    Given 用户 "alice" 有 20 条通知且全部帖子不存在
    When 用户 "alice" 请求第 1 页通知且每页 20 条
    Then 返回通知条数为 0 且总数为 20

  Scenario: 旧版带 postId 的删帖通知被读侧过滤
    Given 通知 "n_legacy_delete" 类型 "delete_post" 目标用户 "alice" 帖子 "post_dead" 未读
    And 帖子 "post_dead" 不存在
    When 用户 "alice" 请求第 1 页通知
    Then 返回通知不包含 "n_legacy_delete"

  Scenario: 云函数返回 deleted 为 0 时不回落到批大小
    Given 数据库中有 5 条携带帖子 "m1_post" 的通知
    And 删除操作返回 deleted 为 0
    When 调用真实云函数 deleteByPost 删除 "m1_post"
    Then 云函数返回 deleted 为 0 且通知剩余 5 条

  Scenario: main 的 deleteByPost 分支删除正确集合
    Given 数据库中有 3 条携带帖子 "main_post" 的通知
    When 调用云函数 main 执行 deleteByPost 删除 "main_post"
    Then 删除集合名为 "gm_forum_notifications_local" 且 deleted 为 3

  Scenario: 云函数清理超时走本地兜底且删帖 resolve
    Given 帖子 "post_timeout" 存在且作者为 "alice"
    And 通知 "n_timeout" 携带帖子 "post_timeout"
    And 云函数清理将挂起不返回
    When 管理员 "mod" 在假定时器推进 10 秒后删除帖子 "post_timeout"
    Then 删除帖子操作正常 resolve 且帖子 "post_timeout" 已不存在

  Scenario: 帖子反查超时按 fail-open 返回原页
    Given 用户 "alice" 有 2 条通知且帖子反查将超时
    When 用户 "alice" 在假定时器推进 10 秒后请求第 1 页通知
    Then 返回通知条数为 2 且总数为 2

