@deploy
Feature: 部署目标路径推导（项目 id 允许中文）

  背景：项目 id 允许中文（用户用中文名建项目是正常需求），但静态托管路径必须是 ASCII。
  曾出现「项目 id 不合法，拒绝部署」——中文项目名必然无法部署。
  现在原始 id 先做安全校验，再转 slug 作为部署路径；id 与本地目录名都不变。

  Scenario: 中文项目名应能推导出合法部署路径
    Given 项目 id 为 "测试1"
    When 推导部署目标路径
    Then 不应抛异常
    And 路径应匹配 "/games/<ascii>/" 形式

  Scenario: 纯中文项目名应转为稳定哈希 slug
    Given 项目 id 为 "我的第一个游戏"
    When 推导部署目标路径
    Then 目标路径应为 "p-<8位十六进制>" 形式
    And 同一 id 连续推导两次结果应一致

  Scenario: ASCII 项目 id 应原样保留
    Given 项目 id 为 "project-1796791180572"
    When 推导部署目标路径
    Then 目标路径应为 "/games/project-1796791180572/"

  Scenario: 含特殊字符或路径穿越的 id 必须被拒绝
    Given 以下非法项目 id
      | id  |
      | ..  |
      | ../x |
      | a/b |
      | a\\b |
      | a:b |
    When 推导部署目标路径
    Then 每一次都应抛「项目 id 不合法，拒绝部署」

  Scenario: 空 id 必须被拒绝
    Given 项目 id 为空字符串
    When 推导部署目标路径
    Then 应抛「项目 id 不合法，拒绝部署」
