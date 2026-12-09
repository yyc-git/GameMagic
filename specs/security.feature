@security
Feature: 安全回归

  Scenario: 恶意需求在 index.html 与 README.md 中被转义
    Given daemon 已在临时端口启动并带安全根目录
    When 创建项目 "xss-proj" 需求为 "<script>alert(1)</script>"
    Then index.html 与 README.md 不应含原始 script 标签
    And 二者应含转义后的 &lt;script&gt;

  Scenario: 正常中文与换行仍然保留
    Given daemon 已在临时端口启动并带安全根目录
    When 创建项目 "normal-proj" 需求为 "第一行\n第二行 <b>粗体</b>"
    Then index.html 应保留换行与中文
    And 粗体标签应被转义

  Scenario: 恶意 projectId 无法穿越 projectsRoot
    Given daemon 已在临时端口启动并带安全根目录
    When 用 3 种编码 projectId 请求事件
    Then 状态码应为 400 或 403
    And 响应不应泄露父目录哨兵

  Scenario: 外源 Origin 的创建请求被拒绝
    Given daemon 已在临时端口启动并带安全根目录
    When 使用外源 Origin POST /api/projects
    Then 应返回 403
    And 项目目录不应被创建

  Scenario: 恶意 projectId 的部署被拒绝且不执行
    Given daemon 已在临时端口启动并带安全根目录
    When 直接以恶意 projectId 调用 flow-deploy
    Then 应报 projectId 不合法
    And 不应创建 INJECTED 目录
    When 通过 HTTP 以恶意 projectId 请求部署
    Then 应返回 400
    And 项目根不应出现 INJECTED

  Scenario: 静态服务器拒绝兄弟前缀穿越
    Given daemon 已在临时端口启动并带安全根目录
    When 请求 "/..%2fdist-evil/x"
    Then 应返回 403
