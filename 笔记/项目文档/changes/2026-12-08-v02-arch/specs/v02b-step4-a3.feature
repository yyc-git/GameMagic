@v02b-step4-a3
Feature: A3 修改不阻塞（daemon 级）
  改动在副本里准备好；只有用户明确「切换」才真正加载新内容。

  Scenario: 用户切换后才加载新版本
    Given daemon 已在临时端口启动
    And 项目 "demo" 已存在且可运行
    And 副本中已准备新增文字 "欢迎来到新版本"
    When 用户在切换前运行项目
    Then 预览正文不应包含 "欢迎来到新版本"
    When 用户点击切换到新版本
    Then 预览正文应包含 "欢迎来到新版本"

  Scenario: 用户保留当前版本时内容不变
    Given daemon 已在临时端口启动
    And 项目 "demo" 已存在且可运行
    And 副本中已准备新增文字 "保留旧版本"
    When 用户点击保留当前版本
    Then 预览正文不应包含 "保留旧版本"
    And 不应写入 ai.patch.applied
    And 副本应仍然存在
