@v02b-step4-ui
Feature: V0.2b Step 4 UI（A3 / A4 / A5 / A6）
  用 @testing-library/react + jsdom 对 Pillowfort 对标的四项做 DOM 断言。

  Background:
    Given 使用 jsdom 测试环境

  Scenario: A3 准备新版本期间预览仍可交互
    Given 预览已打开且正在准备新版本
    When 渲染运行预览
    Then iframe 应存在且未禁用
    And 应提示当前版本仍可试玩

  Scenario: A3 新版本就绪后由用户决定
    Given 预览已打开且新版本已就绪
    When 渲染运行预览
    Then 应显示「新版本已就绪」
    And 应显示「切换到新版本」与「保留当前版本」
    When 点击「切换到新版本」
    Then 切换回调应被触发
    When 点击「保留当前版本」
    Then 保留回调应被触发

  Scenario: A4 在这里改带出零段上下文并聚焦输入框
    Given 当前页面没有增加的说明文字
    When 渲染预览与功能流程联动
    Then 预览应有「在这里改」按钮
    When 点击「在这里改」
    Then 功能流程应显示「当前页面还没有增加的说明文字」
    And 文本输入框应获得焦点

  Scenario: A4 有 N 段说明文字时上下文正确
    Given 当前页面已有 2 段增加的说明文字
    When 渲染功能流程
    Then 功能流程应显示「当前页面已有 2 段说明文字」
    And 输入框 placeholder 应提示可继续增加或删除

  Scenario: A5 无法匹配时给出可点击引导
    Given 提交「把背景改成深空星空」且能力不匹配
    When 渲染功能流程
    Then 应出现至少 2 个可点击引导项
    And 应显示「当前只支持以上两项」

  Scenario: A5 点击增加只聚焦且不直接执行
    Given 能力不匹配且页面没有可删除的文字
    When 渲染功能流程
    And 点击「增加一段说明文字」
    Then 文本输入框应获得焦点
    And placeholder 应为「输入要加的文字，例如：欢迎来到我的世界」
    And 不应触发执行或落盘

  Scenario: A5 无内容时删除引导禁用
    Given 能力不匹配且页面没有可删除的文字
    When 渲染功能流程
    Then 删除引导按钮应禁用

  Scenario: A6 对外表述直接可用且不夸大
    Given 新建项目面板待渲染
    When 渲染新建项目面板
    Then 应显示「产出直接可用的游戏，不是需要重写的原型」
    And 应显示「本平台的每次改动都在能力清单内」
    And 源码不应出现夸大的能力表述

  Scenario: A4 红线 不得引入框选或批注半成品
    Given gm-ui 源码目录已定位
    When 读取 gm-ui 源码
    Then 源码不应出现 canvas、drawRect、annotat、圈选、批注、框选
