@ui-states
Feature: UI 状态与快照
  用 @testing-library/react + jsdom 渲染平台外壳与面板，
  对关键状态做快照，作为 UI 的 BDD 依据。

  Background:
    Given 使用 jsdom 测试环境
    And 所有 RPC 调用被替换为固定返回的桩

  Scenario: 初始加载态
    Given 项目列表请求尚未返回
    When 渲染应用外壳
    Then 应显示加载态
    And 应生成初始加载态快照

  Scenario: 空项目列表
    Given 项目列表请求返回空数组
    When 渲染项目列表面板
    Then 应显示空状态文案
    And 应生成空列表快照

  Scenario: 有项目列表
    Given 项目列表返回 2 个项目
    When 渲染项目列表面板
    Then 应显示 2 个项目卡片
    And 应生成有项目列表快照

  Scenario: AI 运行中展示阶段
    Given AI 事件流推送 stage analyze、plan、edit
    When 渲染 AI 面板
    Then 应显示“阅读项目”“规划改动”“修改页面”三个阶段标签
    And 应生成 AI 运行中快照

  Scenario: 原文默认折叠并可展开
    Given 某阶段带有 reasoning 原文块
    When 渲染该阶段并检查 details 元素
    Then details 应默认未展开
    When 用户点击展开
    Then 应显示技术细节且不显示 reasoning 原文
    And 应生成展开态快照

  Scenario: patch 审阅态
    Given work.diff 返回 2 个 modified 文件
    When 渲染 patch 审阅面板
    Then 应显示 2 个文件及其增删行数
    And 应显示“应用”与“丢弃”按钮
    And 应生成 patch 审阅快照

  Scenario: 部署失败红条与提示
    Given 部署返回 ok false 且带 hint
    When 渲染错误横幅
    Then 应以错误样式显示失败信息
    And 应显示 hint 文本
    And 应生成部署失败快照

  Scenario: 撤销与重做按钮禁用态
    Given task 的 cursor 为 0 且无更多检查点
    When 渲染操作栏
    Then 撤销按钮应禁用
    And 重做按钮应禁用
    And 应生成按钮禁用态快照

  Scenario: 快照文件存在
    Given 上述场景已运行
    When 检查 __snapshots__ 目录
    Then 每个场景对应的快照文件应存在
    And 再次运行快照应保持一致

  Scenario: 流程主面板只显示加工后的中文文案序列
    Given 一组覆盖创建与 AI 应用的事件
    When 渲染项目详情面板
    Then flow-label 序列应为预期中文文案
    And 主面板不应出现内部事件名、step id 或错误码

  Scenario: 技术细节默认隐藏点击后出现
    Given 一组覆盖创建与 AI 应用的事件
    When 渲染项目详情面板
    Then 技术细节应默认隐藏
    When 点击显示技术细节
    Then 应出现原始事件

  Scenario: 失败事件显示可读原因且原始错误码留在技术细节
    Given 一条 ai.patch.failed 事件
    When 渲染项目详情面板
    Then 应显示可读失败原因
    And 主面板不应出现原始错误码
    When 点击显示技术细节
    Then 技术细节应包含原始错误码

  Scenario: 新建项目面板提供项目名与项目描述
    Given 一个受控的新建项目面板
    When 填入项目名与项目描述
    Then 提交按钮应从禁用变为可用
    When 点击提交
    Then 提交回调应被触发
