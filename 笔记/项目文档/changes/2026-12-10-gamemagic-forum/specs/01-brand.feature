@brand
Feature: GameMagic 论坛品牌与无残留
  论坛从 GTS-Play 移植到 GameMagic 后，对外品牌必须全部换成「游戏魔法 / GameMagic」，
  且渲染结果中不得再出现旧品牌与旧外链主机名。

  Background:
    Given 论坛应用以本地构建运行在测试环境
    And 渲染首页（HomePage）并注入 admin 登录态

  Scenario: 首页标题与站点名为 GameMagic 品牌
    When 读取 document.title 与 og:site_name
    Then document.title 应等于 "游戏魔法 论坛 — 玩家社区"
    And og:site_name 应等于 "游戏魔法 论坛"

  Scenario: 首页渲染文本不含旧品牌与旧外链
    When 统计 document.body.textContent 中 "巨大娘" 的出现次数
    And 统计 "Giantess" 的出现次数
    And 统计 "gts-play.cn" 的出现次数
    And 统计 "GTS-Play" 的出现次数
    Then 上述四个关键字的出现次数应均为 0

  Scenario: Header 不再渲染任何指向 GTS 的外链
    When 查询 header 内 href 含 "gts-play.cn" 的链接数量
    And 查询 header 内 href 含 "discord" 的链接数量
    And 查询 header 内 href 含 "qm.qq.com" 的链接数量
    Then 三类链接的数量应均为 0

  Scenario: 英文版标题使用 GameMagic
    Given 将论坛语言切换为 en
    When 读取 document.title
    Then document.title 应等于 "GameMagic Forum — Community"

  Scenario: SEO 结构化数据使用新站点名
    When 读取首页 JSON-LD 的 name 字段
    Then name 应等于 "游戏魔法 论坛"
    And name 不应包含 "巨大娘"
