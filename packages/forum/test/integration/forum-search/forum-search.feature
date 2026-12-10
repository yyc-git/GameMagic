Feature: 论坛搜索相关度与分页
  搜索由 gm-forum-search 云函数在服务端打分：疑问词剥离、中文二元组、BM25、长查询命中门槛。
  本 feature 直接覆盖 search-core + 论坛字段映射的纯函数行为。

  Scenario: 长问句剥离疑问词后仍能召回
    Given 论坛搜索夹具
    When 以长问句 "请问如何做搜索引擎优化" 搜索
    Then 长问句结果包含帖子 "seo-guide"
    And 展示词回显包含整段 "做搜索引擎优化"
    And 展示词回显不含疑问词

  Scenario: 中文标题命中
    Given 论坛搜索夹具
    When 以中文词 "搜索引擎" 搜索
    Then 中文标题检索结果包含帖子 "seo-guide"

  Scenario: 英文标题命中
    Given 论坛搜索夹具
    When 以英文词 "optimization" 搜索
    Then 英文标题检索结果包含帖子 "seo-guide"

  Scenario: 英文正文命中
    Given 论坛搜索夹具
    When 以英文词 "giantess" 搜索
    Then 英文正文命中帖子 "city-rampage"

  Scenario: 长查询命中门槛生效
    Given 论坛搜索夹具
    When 以长问句 "搜索索引引擎优化" 搜索
    Then 命中门槛过滤掉弱相关帖子 "weak-match"
    And 强相关帖子 "seo-guide" 仍在结果中

  Scenario: total 是真实命中数而不是本页条数
    Given 论坛搜索夹具
    When 以关键词 "引擎" 分页搜索每页 2 条
    Then 首页返回 2 条但 total 为 5
    And 首页 hasMore 为 true

  Scenario: 分页不重复
    Given 论坛搜索夹具
    When 以关键词 "引擎" 搜索第 1 页每页 2 条
    And 以关键词 "引擎" 搜索第 2 页每页 2 条
    Then 两页帖子 id 不重复

  Scenario: 空查询返回空
    Given 论坛搜索夹具
    When 以空查询搜索
    Then 返回空结果且 total 为 0

  Scenario: 结果项回填论坛行字段
    Given 论坛搜索夹具
    When 以中文词 "搜索引擎" 搜索
    Then 结果项 "seo-guide" 的 title 是非空字符串
    And 结果项 "seo-guide" 的 contentPreview 非空且不含对象字符串
    And 结果项 "seo-guide" 的标题与入参行一致

  Scenario: 只靠标签词命中
    Given 论坛搜索夹具
    When 以标签词 "精华专栏" 搜索
    Then 标签检索结果包含帖子 "seo-guide"

  Scenario: pageSize 超上限被收敛
    Given 论坛搜索夹具
    When 以关键词 "搜索引擎" 请求每页 9999 条
    Then 返回的 pageSize 为 50

  Scenario: 分页循环拉全量
    Given 伪造数据库共 1200 条每页最多返回 500 条
    When 调用 fetchAllRows 全量拉取
    Then 拉取结果条数为 1200

  Scenario: TTL 内重复加载缓存只拉取一次
    Given 可计数的论坛搜索数据库
    When 同一数据库连续两次加载搜索缓存
    Then fetchAllRows 仅拉取 1 次
    And 缓存对象包含 index、rowsById、builtAt

  Scenario: TTL 过期后重新拉取
    Given 可计数的论坛搜索数据库并冻结初始时钟
    When 首次加载后把时钟推进超过 TTL 再加载
    Then fetchAllRows 累计拉取 2 次

  Scenario: 并发加载共享同一次拉取
    Given 可计数的论坛搜索数据库用于并发
    When 同一数据库并发两次加载搜索缓存
    Then fetchAllRows 并发下仅拉取 1 次

  Scenario: 相同相关度按真实发布时间倒序
    Given 两篇相关度相同但时间格式不同的文档
    When 按引擎检索这两篇文档
    Then 较新的文档排在前

  Scenario: 云函数空 result 时搜索失败
    Given 云函数依次返回空 result 与 undefined
    When 调用 searchPosts 搜索 "引擎"
    Then searchPosts 以 forum-search returned empty result 拒绝
