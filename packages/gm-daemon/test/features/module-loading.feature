@module-loading
Feature: 平台模组加载（纯 JSON 定义）
  平台模组只是数据与资产：包根的 module.json 描述身份，src/module.json 描述行为。
  运行时按种类（kind）调度，不再通过代码产物（dist/ESM bundle）加载模组。

  Background:
    Given daemon 已在临时端口启动并绑定 127.0.0.1
    And 宿主已获得有效的 RPC Token
    And 已扫描 platform-modules 下的全部模组

  Scenario: 平台模组是纯 JSON 定义并按种类注册
    When 按种类读取默认模组
    Then 三个平台模组都应可用
    And 每个模组的 src 中不应包含任何 TypeScript 文件

  Scenario: 模组定义的步骤 op 必须在运行时 op 表中
    When 检查每个模组的全部步骤
    Then 不应存在未知 op

  Scenario: RPC 暴露的模组视图不泄露文件系统路径
    When 通过 RPC 读取平台模组视图
    Then 返回结果中不应包含绝对路径
    And 返回的种类数量应为 3
