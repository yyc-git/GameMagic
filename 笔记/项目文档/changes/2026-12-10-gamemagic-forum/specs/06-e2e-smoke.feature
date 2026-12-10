@e2e-smoke
Feature: GameMagic 论坛 E2E smoke（@gts/e2e-core）
  本 feature 是规格记录；可执行物是 test/e2e/scenarios/gm-forum-smoke.json。
  由 @gts/e2e-core 的 run-regression 以 --env local 执行，端口段 43210-43219。
  前置：论坛本地服务已启动（webpack-dev-server，端口 8094 或 core 注入的预览端口）。

  Scenario: 启动后页面标题含 GameMagic 品牌
    Given e2e core 以场景 gm-forum-smoke.json 与 --env local 启动浏览器
    When 打开论坛首页并等待文本 "游戏魔法"
    Then 页面 document.title 应包含 "游戏魔法"
    And 运行日志应出现 "Result: PASSED"

  Scenario: 真实页面无旧品牌与旧主机名
    Given 已打开论坛首页
    When 统计 document.body.innerText 中 "巨大娘" 的出现次数
    And 统计 "gts-play.cn" 的出现次数
    Then 两个关键字的出现次数应均为 0

  Scenario: 真实页面不存在注册入口
    Given 已打开论坛首页且未登录
    When 按按钮名称 "注册" 查询
    Then 查询结果应为 null

  Scenario: smoke 场景本身在退栈端口段内收尾
    Given run-regression 以 --teardown-ports 43210-43219 启动
    When 场景运行结束
    Then 43210-43219 内不应残留监听进程
