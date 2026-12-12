@apply-proposal
Feature: 提案确认与应用

  Scenario: 提案确认只改 index.html 的 gm-desc 节点，并走完 mustTouch
    Given 一个可运行的项目 "demo"
    When 输入模糊需求 "把背景改成深空星空"
    Then 返回 E_CAPABILITY_UNMATCHED 且未创建副本
    When 输入加文字需求 "在页面加一句『你好世界』"
    Then 匹配到能力 add-index-text 且参数 text 为 "你好世界"
    When 确认执行第一个提案
    Then 第一个 diff 只包含 index.html 且新增 1 行、删除 0 行
    And 第一个 diff 预览包含 data-gm-ai="added" 与 "你好世界"
    When 应用第一个改动
    Then 项目 index.html 含 data-gm-ai="added" 的 div 且内容为 "你好世界"
    When 输入删除需求 "删除已增加的文字"
    Then 匹配到能力 remove-index-text
    When 确认执行第二个提案
    Then 第二个 diff 只包含 index.html 且删除 1 行、新增 0 行
    When 应用第二个改动
    Then 项目 index.html 不再含 data-gm-ai="added"
