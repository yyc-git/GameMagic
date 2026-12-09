@new-project-index
Feature: 新建项目首页渲染

  Scenario: 新建项目后 index.html 渲染项目名与项目描述并保留能力锚点
    Given daemon 已在临时端口启动
    When 新建项目 "starry" 名 "星空物语" 需求 "一个关于星空的小游戏"
    Then index.html 应包含 title、gm-title 与 gm-desc-src
    And index.html 应包含 main 容器
