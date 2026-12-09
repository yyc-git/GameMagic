@delete-path
Feature: 删除路径不能绕过笼子

  Scenario: 只声明 index.html 的 patch 不能夹带 README.md 删除
    Given 一个含 README.md 的真实项目 "demo"
    When 只在副本里删除 README.md 并提交只声明 index.html 的 patch
    Then 应返回 E_CAGE_REQUIRED
    And 错误信息应包含 README.md
    And 真实项目仍保留 README.md
