@permissions
Feature: manifest 权限强制

  Scenario: activate 收到受权限检查的 rpc 客户端
    Given 一个只声明 state.* 权限的模组
    When activate 调用 fs.write
    Then 应抛出 E_FORBIDDEN
    And 底层传输不应收到 fs.write
    And invoke attempt 应正常返回

  Scenario: invoke 会用模组权限包裹 ModContext 参数
    Given 一个只声明 state.* 权限的模组
    When invoke 调用 attempt 并尝试 fs.write
    Then 应抛出 E_FORBIDDEN
    And 底层传输不应收到 fs.write
