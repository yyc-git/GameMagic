Feature: Forum Search 云函数未部署时的已知缺口（D11）

  搜索依赖 gm-forum-search 云函数；本地/未部署时前端无客户端兜底，
  调用会直接抛错，页面进入错误态（不 mock 成成功）。

  Scenario: 搜索云函数不可用时搜索抛错
    Given 搜索云函数不可用
    When 用户搜索 "strategy"
    Then 搜索调用抛出错误且错误信息包含 "gm-forum-search"
