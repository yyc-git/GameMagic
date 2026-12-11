@platform-module @kind-platform-edit
Feature: platform.edit AI 改进模组
  作为平台用户
  我希望改动经过完整步骤（笼子、预览、断言、用户侧审核、回归）
  这样平台只放行符合我意图且通过用户侧审核的改动

  Background:
    Given 平台注册表已加载 platform-modules 下的 package 定义
    And 平台注册表识别 3 个平台种类
    And 资产库中存在资产 "rules.capability.ai-edit"
    And 已存在项目 "star-story"

  Scenario: 按种类解析默认编辑模组
    When 内核按种类 "platform.edit" 请求默认模组
    Then 应解析到默认模组
    And 该模组定义中步骤顺序应为
      | step          |
      | capability-match |
      | generate-patch |
      | cage-static   |
      | preview-start |
      | assert-bdd    |
      | review-adapt  |
      | review-code   |
      | review-regress |

  Scenario: 能力匹配失败时不生成 patch
    When 对项目 "star-story" 请求能力清单外的改动
    Then 应返回错误 "E_CAPABILITY_UNMATCHED"
    And 不应创建 work 副本
    And 不应写入事件 "ai.patch.ready"

  Scenario: 静态笼子失败时不改真项目
    Given work 副本中的改动会越过允许范围
    When 对项目 "star-story" 执行编辑流程
    Then 步骤 "cage-static" 应失败
    And 应写入事件 "cage.blocked"
    And 真项目文件不应发生变化

  Scenario: 审核使用用户侧判据
    When 编辑流程执行到步骤 "review-code"
    Then 审核判据应包含 "A1 用户意图一致"
    And 审核判据应包含 "A2 未越界"
    And 审核判据应包含 "A3 可逆"
    And 审核判据应包含 "A4 测试代码真断言"
    And 审核判据不应直接使用 GTS-Play 的 L2 适配审条目

  Scenario: 审核阶段必须同时审核 diff 和测试代码
    Given work 副本中改动了 index.html
    And work 副本中新增了对应的 .feature 与 .steps.ts
    When 编辑流程执行到步骤 "review-code"
    Then 审核输入应包含源码 diff
    And 审核输入应包含测试代码 diff

  Scenario: 改动与用户意图不一致时审核不通过
    Given work 副本中的改动与用户需求不是同一件事
    When 编辑流程执行到步骤 "review-adapt"
    Then 步骤 "review-adapt" 应失败
    And 应返回错误 "E_REVIEW_INTENT_MISMATCH"
    And 不应应用 patch

  Scenario: 改动越界动了目标以外的内容时审核不通过
    Given work 副本中除目标元素外还改动了其它内容
    When 编辑流程执行到步骤 "review-adapt"
    Then 步骤 "review-adapt" 应失败
    And 应返回错误 "E_REVIEW_OUT_OF_SCOPE"
    And 不应应用 patch

  Scenario: 改动不可撤销时审核不通过
    Given 改动无法通过撤销回到改动前状态
    When 编辑流程执行到步骤 "review-code"
    Then 步骤 "review-code" 应失败
    And 应返回错误 "E_REVIEW_NOT_REVERSIBLE"
    And 不应应用 patch

  Scenario: 改动行为但没有改测试时审核不通过
    Given work 副本中改动了 index.html
    And work 副本中没有新增或修改任何测试代码
    When 编辑流程执行到步骤 "review-code"
    Then 步骤 "review-code" 应失败
    And 应返回错误 "E_REVIEW_TEST_MISSING"
    And 不应应用 patch

  Scenario: 测试被弱化时审核不通过
    Given work 副本中的测试改动删除了既有断言
    When 编辑流程执行到步骤 "review-code"
    Then 步骤 "review-code" 应失败
    And 应返回错误 "E_REVIEW_TEST_WEAKENED"
    And 不应应用 patch

  Scenario: 审核通过后执行复审回归
    Given 能力匹配、patch、笼子、预览、断言、用户侧审核均通过
    When 编辑流程执行到步骤 "review-regress"
    Then 应运行审核后的回归断言
    And 结果中的通过状态应以审核之后那次回归为准
    And 通过后才允许写入事件 "cage.passed"

  Scenario: 审核失败保留 work 副本且真项目不变
    Given work 副本中的改动未通过用户侧适配审
    When 编辑流程执行到步骤 "review-adapt"
    Then 应返回 failedStep "review-adapt"
    And work 副本应仍然存在
    And 真项目文件不应发生变化
