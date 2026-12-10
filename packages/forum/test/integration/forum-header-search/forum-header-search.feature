Feature: 论坛头部搜索折叠状态机
  移动端搜索框由图标按钮折叠/展开，状态变化必须反映在 aria-expanded 与 is-open 类名上

  Scenario: 点击搜索图标展开搜索框
    Given 未登录用户渲染论坛头部
    When 点击搜索折叠按钮
    Then 搜索折叠按钮的 aria-expanded 为 "true"
    And 搜索中心区包含 is-open 类
    And 搜索输入框存在于 DOM 中

  Scenario: 再次点击收起搜索框
    Given 未登录用户渲染论坛头部
    When 点击搜索折叠按钮
    And 再次点击搜索折叠按钮
    Then 搜索折叠按钮的 aria-expanded 为 "false"
    And 搜索中心区不包含 is-open 类

  Scenario: 输入有值后失焦保持展开
    Given 未登录用户渲染论坛头部
    When 点击搜索折叠按钮
    And 在搜索输入框输入 "giantess"
    And 搜索输入框失焦
    Then 搜索折叠按钮的 aria-expanded 为 "true"
    And 搜索中心区包含 is-open 类

  Scenario: 输入为空失焦后收起
    Given 未登录用户渲染论坛头部
    When 点击搜索折叠按钮
    And 搜索输入框失焦
    Then 搜索折叠按钮的 aria-expanded 为 "false"
    And 搜索中心区不包含 is-open 类

  Scenario: 提交搜索后收起并跳转搜索页
    Given 未登录用户渲染论坛头部
    When 点击搜索折叠按钮
    And 在搜索输入框输入 "giantess"
    And 按下回车提交搜索
    Then 搜索中心区不包含 is-open 类
    And 路由跳转到搜索页且携带查询参数 "giantess"

  Scenario: 登录态图标按钮具有可访问名
    Given 登录用户 "tester" 渲染论坛头部
    Then 发帖按钮的可访问名为 "发帖"
    And 用户按钮的可访问名为 "tester"
