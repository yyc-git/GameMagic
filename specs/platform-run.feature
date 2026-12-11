@platform-run
Feature: platform.run 四步流程
  作为平台内核
  我希望按 JSON 定义的步骤启动项目并返回 URL
  这样运行流程不写在代码里

  Background:
    Given daemon 已在临时端口启动
    And 已加载 platform-modules 平台模组定义
    And 项目 "runner" 已通过 platform.project 创建

  Scenario: run 四步可跑通并返回可访问 URL
    When 用 "platform-run" 的定义运行项目 "runner"，参数为 {}
    Then 结果应成功
    And 已执行步骤应为 "launch" "health" "report"
    And 冒烟步骤状态应为 "skipped"
    And 运行结果应可通过 HTTP 访问

  Scenario: 冒烟开启时执行冒烟步骤
    When 用 "platform-run" 的定义运行项目 "runner"，参数为 {"smoke":true}
    Then 结果应成功
    And 已执行步骤应为 "launch" "health" "smoke" "report"
    And 运行结果应可通过 HTTP 访问

  Scenario: 端口超出范围时不启动进程
    When 用 "platform-run" 的定义运行项目 "runner"，参数为 {"port":43199}
    Then 结果应失败
    And 错误码应为 "E_BAD_PARAMS"
    And 不应执行任何步骤
