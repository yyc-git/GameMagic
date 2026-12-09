@deploy-cli
Feature: 部署 CLI 可执行性

  Scenario: 能解析可执行的 tcb JS 入口并运行 --version
    Given 一个 tcb CLI 桩
    When 解析 tcb 入口并以 --version 运行
    Then 入口应为绝对路径
    And 进程应成功退出并输出版本号
