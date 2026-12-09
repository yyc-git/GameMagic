@cage
Feature: Agent 笼子七道检测
  agent 的输出必须走过七道机器检测；全过才写回真项目，任一道不过就停在原地。
  判定标准由平台提供，模型只能填内容。

  Background:
    Given 一个隔离的临时项目 "demo" 与基础规范

  Scenario: ①结构不合法触发重试且不超过 3 次
    Given agent 连续输出非法结构
    When 用 runCageWithRetry 重试
    Then 最多尝试 3 次后返回失败
    And 重试提示里应附带合法样例
    When agent 在第 3 次输出结构合法但越界的 patch
    Then 重试在第 3 次后停止且 needsRetry 为 false

  Scenario: ②改到 scope 外文件被拒
    Given 规范 scope 只允许 "index.html"
    When patch 同时修改 "index.html" 与 "evil.txt"
    Then 卡在第 2 道且 detail 含 "scope 外"

  Scenario: ③修改机制文件被拒
    Given 规范把 "kernel/**" 列为机制路径
    When patch 修改 "kernel/index.ts"
    Then 卡在第 3 道

  Scenario: ④新增依赖被拒
    Given 项目 package.json 的 dependencies 为空
    When patch 给 package.json 新增 "left-pad"
    Then 卡在第 4 道

  Scenario: ⑤类型检查不过被拒
    Given patch 写入类型错误的 TypeScript
    When 执行七道检测
    Then 卡在第 5 道且 detail 含 "tsc"

  Scenario: ⑥运行期目标元素缺失被拒
    Given 页面被改成不含 "#app"
    When 执行七道检测
    Then 卡在第 6 道

  Scenario: ⑦回归场景存在但无 test 脚本时标注 skipped
    Given 项目 inherited 下有一个场景但没有 test 脚本
    When 执行七道检测
    Then 第 7 道应为跳过且不阻塞

  Scenario: ⑧有场景且有 test 脚本时第 7 道通过
    Given 项目 inherited 下有一个场景且有可执行的 test 脚本
    When 执行七道检测
    Then 第 7 道应为通过

  Scenario: ⑨有场景但测试未加载 .feature 时第 7 道标 skipped
    Given 项目 inherited 下有场景且 jest 能跑但没有任何测试加载该 feature
    When 执行七道检测
    Then 第 7 道应为跳过且不阻塞

  # 实现补充（能力 4：cage.mustTouch 必须命中声明目标）
  Scenario: ⑩未命中声明目标时第 2 道拒绝
    Given 规范要求必须修改 "index.html"
    When patch 只修改 scope 内的 "style.css"
    Then 卡在第 2 道且 detail 含 "未命中声明目标"

  # 实现补充（能力 10：N6 gate7 skipped 与 ok 分离，未执行不得标通过）
  Scenario: ⑪非 jest 测试脚本时第 7 道标 skipped 且不冒充通过
    Given 项目 inherited 下有场景但 test 脚本不是 jest
    When 执行七道检测
    Then 第 7 道应为跳过且 detail 含 "仅支持 jest"

  Scenario: 七道全过才 apply
    Given scope 允许 "index.html" 且页面含 "#app"
    When 经笼子应用 patch
    Then 七道检测全为 true
    And 事件流包含 cage.passed 与 ai.patch.applied

  Scenario: 卡住时自动回退且项目不变
    Given scope 只允许 "index.html"
    When 提交一个改了 scope 外文件的 patch
    Then 不 apply 且 "index.html" 内容不变
    And 事件流包含 cage.check 且第 2 道 ok=false
