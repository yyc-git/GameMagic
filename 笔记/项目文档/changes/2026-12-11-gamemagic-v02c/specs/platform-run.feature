@platform-module @kind-platform-run
Feature: platform.run 运行模组
  作为平台用户
  我希望运行项目后拿到可访问 URL
  这样我可以在预览里看到游戏

  Background:
    Given 平台注册表已扫描 platform-modules/*/module.json
    And 已存在项目 "star-story"

  Scenario: 按种类解析默认运行模组
    When 内核按种类 "platform.run" 请求默认模组
    Then 应解析到默认模组
    And 该模组定义中应声明步骤 "launch"
    And 该模组定义中应声明步骤 "health"
    And 该模组定义中应声明步骤 "report"

  Scenario: 启动进程并返回 URL
    Given 端口区间 43200 到 43209 中至少有一个可用端口
    When 对项目 "star-story" 执行运行流程
    Then 步骤 "launch" 应成功
    And 步骤 "health" 应成功
    And 返回结果应包含以 "http://127.0.0.1:" 开头的 URL
    And 应写入事件 "run.started"

  Scenario: 所有端口不可用时返回错误
    Given 端口区间 43200 到 43209 全部被占用
    When 对项目 "star-story" 执行运行流程
    Then 应返回错误 "E_NOT_READY"
    And 应写入事件 "error.run"

  Scenario: 未开启冒烟时跳过冒烟步骤
    When 对项目 "star-story" 以 smoke=false 执行运行流程
    Then 步骤 "smoke" 应为 skipped
    And 返回结果应包含 URL

  Scenario: 开启冒烟时执行冒烟
    When 对项目 "star-story" 以 smoke=true 执行运行流程
    Then 应执行步骤 "smoke"
    And 冒烟失败时应返回错误 "E_SMOKE_FAILED"

  Scenario: 运行模组没有编辑类步骤
    When 内核按种类 "platform.run" 请求默认模组
    Then 该模组定义中不应声明步骤 "review-code"
    And 该模组定义中不应声明步骤 "cage-static"
