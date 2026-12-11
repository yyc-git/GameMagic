@platform-edit
Feature: platform.edit 八步流程与用户侧审核
  作为平台内核
  我希望按 JSON 定义完成改进并在审核失败时不改真项目
  这样用户看到的改动符合意图且不越界

  Background:
    Given daemon 已在临时端口启动
    And 已加载 platform-modules 平台模组定义
    And 项目 "demo" 已通过 platform.project 创建

  Scenario: edit 八步可跑通并应用真实改动
    When 用 "platform-edit" 的定义改进项目 "demo"，参数为 {"prompt":"在页面加一句\"新内容\"","verify":"bdd"}
    Then 结果应成功
    And 已执行步骤应为 "capability-match" "generate-patch" "cage-static" "preview-start" "assert-bdd" "review-adapt" "review-code" "review-regress"
    And 产物断言应落在渲染后页面
    And 真项目页面应包含 "新内容"

  Scenario: A2 越界改动被审核拦下且真项目不变
    When 准备一个额外改动了标题的副本并只运行 review.adapt
    Then 结果应失败
    And failedStep 应为 "review-adapt"
    And 错误码应为 "E_REVIEW_OUT_OF_SCOPE"
    And 真项目页面标题应仍为 "demo"

  Scenario: A3 没有可撤销基线时拒绝应用
    When 准备一个没有基线检查点的副本并只运行 review.adapt
    Then 结果应失败
    And failedStep 应为 "review-adapt"
    And 错误码应为 "E_REVIEW_NOT_REVERSIBLE"

  Scenario: A4 测试被弱化时拒绝应用
    When 准备一个把测试写成 expect(true) 的副本并只运行 review.code
    Then 结果应失败
    And failedStep 应为 "review-code"
    And 错误码应为 "E_REVIEW_TEST_WEAKENED"

  Scenario: A4 行为改动没有对应测试时拒绝应用
    When 准备一个已有测试但本次未改测试的副本并只运行 review.code
    Then 结果应失败
    And failedStep 应为 "review-code"
    And 错误码应为 "E_REVIEW_TEST_MISSING"
