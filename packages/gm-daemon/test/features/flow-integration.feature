@integration
Feature: 端到端功能流程（真实链路）

  Scenario: 从新建项目到加文字再到运行，全程走真实链路
    Given 新建一个项目，项目名为 "集成测试项目"，项目描述为 "验证端到端流程"
    And 项目的 index.html 已生成，含 gm-title 与 gm-desc-src
    When 用户输入需求 "在页面加一句「端到端验证」"
    Then 平台匹配到能力 add-index-text
    And 提案包含目标文件 index.html 与 patch 预览
    When 用户确认执行
    Then 副本被创建一次（不重复创建，无 E_CONFLICT）
    And 门禁七道全部通过
    When 用户点击应用
    Then 项目根目录的 index.html 含 data-gm-ai="added" 的 div
    And 内容为 "端到端验证"
    When 用户点击运行
    Then 运行服务返回 200
    And 页面正文含 "端到端验证"

  Scenario: 不匹配的需求被明确拒绝，不产生任何副本
    Given 已有一个项目
    When 用户输入需求 "把背景改成深空星空"
    Then 返回 E_CAPABILITY_UNMATCHED
    And 该错误信息包含当前支持的能力清单
    And 未创建任何副本
    And hermes 未被调用

  Scenario: hermes 调用永不退出时仍在硬 deadline 内返回
    Given hermes 命令被替换为永不退出的进程
    When 平台调用 hermes.run
    Then 在 timeoutMs + 8s 内返回（不挂死）
