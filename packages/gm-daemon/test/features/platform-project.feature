@platform-project
Feature: platform.project 与通用执行器
  作为平台内核
  我希望按 JSON 定义的 op 顺序执行步骤
  这样流程顺序来自数据，代码只负责分派能力

  Background:
    Given daemon 已在临时端口启动
    And 已加载 platform-modules 平台模组定义

  Scenario: project 四步按 op 顺序执行
    When 用 "platform-project" 的定义运行项目 "starry"，参数为 {"name":"星空物语","requirement":"一个关于星空的小游戏"}
    Then 结果应成功
    And 已执行步骤应为 "validate-input" "instantiate-template" "verify-scaffold" "commit"
    And 每个步骤结果都应包含 ok、stepId 与 detail
    And 项目 "starry" 的 index.html 不含占位符
    And 项目 "starry" 应包含文件 "index.html" "package.json" "dist/server.js"
    And 项目 "starry" 应有至少 1 个检查点

  Scenario: 缺少必填参数时不执行任何步骤
    When 用 "platform-project" 的定义运行项目 "starry"，参数为 {"name":"星空物语"}
    Then 结果应失败
    And 错误码应为 "E_BAD_PARAMS"
    And 不应执行任何步骤

  Scenario: 参数超长时被拒绝
    When 用 "platform-project" 的定义运行项目 "starry"，参数为 {"name":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","requirement":"x"}
    Then 结果应失败
    And 错误码应为 "E_BAD_PARAMS"

  Scenario: 参数类型错误时被拒绝
    When 用 "platform-project" 的定义运行项目 "starry"，参数为 {"name":123,"requirement":"x"}
    Then 结果应失败
    And 错误码应为 "E_BAD_PARAMS"

  Scenario: 未知参数被拒绝
    When 用 "platform-project" 的定义运行项目 "starry"，参数为 {"name":"n","requirement":"r","extra":true}
    Then 结果应失败
    And 错误码应为 "E_BAD_PARAMS"

  Scenario: 缺少 kind 的定义在加载时被拒绝
    When 校验一个定义：缺少 kind
    Then 校验应失败
    And 校验错误码应为 "E_INVALID_MODULE"
    And 校验错误应包含路径 "kind"

  Scenario: 缺少 steps 的定义在加载时被拒绝
    When 校验一个定义：缺少 steps
    Then 校验应失败
    And 校验错误码应为 "E_INVALID_MODULE"
    And 校验错误应包含路径 "steps"

  Scenario: 未知 op 的定义在加载时被拒绝
    When 校验一个定义：步骤 op 为 "unknown.op"
    Then 校验应失败
    And 校验错误码应为 "E_INVALID_MODULE"
    And 校验错误应包含路径 "steps[0].op"

  Scenario: 执行器遇到未知 op 必须报错而不是跳过
    When 直接执行一个含未知 op "unknown.op" 的步骤列表
    Then 执行结果错误码应为 "E_UNKNOWN_OP"
    And 已执行步骤不应包含 "after"

  Scenario: 步骤失败会中止后续步骤并回报失败步骤
    When 运行一个脚手架检查会失败的自定义定义
    Then 结果应失败
    And failedStep 应为 "verify-scaffold"
    And 错误码应为 "E_SCAFFOLD_INCOMPLETE"
    And 已执行步骤不应包含 "commit"

  Scenario: required 为 false 的步骤失败不中止流程
    When 执行一个可选步骤会失败的定义
    Then 结果应成功
    And 可选步骤状态应为 "failed"
    And 警告数量应为 1
    And 已执行步骤应包含 "final"
