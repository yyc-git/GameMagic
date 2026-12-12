Feature: 游戏模组种类
  游戏模组按 kind 区分：game.page 负责页面渲染，game.logic 负责逐帧逻辑。
  内核显式调度：init 时 page 先挂载、logic 后初始化；frame 时 logic 先 update，page 后 render。

  Scenario: page 模组在 init 时渲染 panels
    Given 注册 game-ui-home 的 game.page 模组
    When 内核 init
    Then 挂载的渲染结果应包含 3 个 panels

  Scenario: logic 模组只 update 不 render
    Given 装载一个 game.logic 探针模组
    When 内核 frame 16
    Then logic 的 update 被调用 1 次
    And logic 不参与 render

  Scenario: 混合注册时 init 顺序 page 先 logic 后
    Given 先 logic 后 page 混合注册
    When 内核 init
    Then init 顺序应为 "page-probe" "logic-probe"

  Scenario: 未知 kind 报错
    Given 注册一个未知 kind 的模组
    When 尝试注册
    Then 抛出错误码 E_GAME_MODULE_KIND_UNKNOWN

  Scenario: 坏 JSON 的 module.json 必须报错而不是被静默跳过
    Given 一个 module.json 语法错误的模组目录
    When 加载该目录的游戏模组
    Then 抛出错误码 E_GAME_MODULE_MANIFEST_INVALID

  Scenario: protocol 与 kind 不匹配必须报错
    Given 一个 game.page 却声明了 gm-protocol 的模组目录
    When 加载该目录的游戏模组
    Then 抛出错误码 E_GAME_MODULE_MANIFEST_INVALID
    And 错误信息应提到 protocol 与种类不匹配

  Scenario: 清单是 JSON null 必须给出明确错误
    Given 一个内容为 null 的 module.json
    When 加载该目录的游戏模组
    Then 抛出错误码 E_GAME_MODULE_MANIFEST_INVALID
    And 错误信息应提到清单必须是 JSON 对象

  Scenario: 内容文件 src/module.json 被合并进定义
    Given 读取 game-ui-home 的内容文件
    When 加载游戏模组
    Then 合并后的定义应含 page.panels 三项

  Scenario: game-ui-home 声明为 page 种类
    Given 读取 game-ui-home 的 module.json
    When 校验声明
    Then kind 应为 game.page
    And protocol 应为 gm-game-protocol-page
