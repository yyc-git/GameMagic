@spawn-env
Feature: spawn 子进程环境白名单与门禁
  daemon 派生的每个子进程（hermes、tcb、proc.exec/spawn、cage 的 tsc/jest）都只拿到过滤后的环境；
  疑似凭据变量与 NODE_OPTIONS / NODE_PATH 一律剔除。
  所有 spawn 站点还要通过静态门禁，未过滤即构建失败。

  Background:
    Given 进程环境中设置了疑似凭据变量

  # 实现补充（能力 2：env.ts 白名单剔除 NODE_OPTIONS / NODE_PATH）
  Scenario: 凭据变量与危险 Node 变量被剔除
    Given 调用方显式覆盖 NODE_OPTIONS 与 NODE_PATH
    When 用 sanitizeChildEnv 生成子进程环境
    Then 结果中不应包含 GM_TCB_API_KEY 等凭据
    And 结果中不应包含 NODE_OPTIONS 与 NODE_PATH

  # 实现补充（能力 9：N4 node --run 被拒 E_SPAWN_DENIED）
  Scenario: node --run 被拒绝
    Given proc.exec 可用
    When 以 cmd "node" 与参数 "--run" "build" 调用 proc.exec
    Then 应返回错误码 E_SPAWN_DENIED

  # 实现补充（能力 8：N2 scripts/spawn-env-check.ts 门禁）
  Scenario: spawn 门禁扫描所有站点
    Given 仓库内所有 spawn 站点
    When 运行 scripts/spawn-env-check.ts
    Then 门禁应以 0 退出并在 PASS 中声明每个站点都已过滤
