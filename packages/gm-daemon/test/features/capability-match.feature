@capability-match
Feature: 能力匹配行为

  Scenario: 模糊请求被拒并给出能力清单
    Given daemon 已在临时端口启动并有项目 "demo"
    When 通过 platform.edit 输入 "把背景改成深空星空"
    Then 返回 E_CAPABILITY_UNMATCHED
    And 错误信息包含 "当前只支持"
    And 未创建任何 work 副本

  Scenario: 缺少文字参数被拒
    Given daemon 已在临时端口启动并有项目 "demo"
    When 通过 platform.edit 输入 "在页面增加一段描述文字"
    Then 返回 E_CAPABILITY_PARAM_MISSING
    And 提示应说明要加什么文字
