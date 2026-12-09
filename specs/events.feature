@events
Feature: 事件溯源

  Scenario: 追加事件分配递增序号并写每日 jsonl
    Given 一个新的空存储
    When 追加事件 step.done
    And 追加事件 task.done 带 actor 与 payload
    Then 第一个事件序号应为 1 且第二个为 2
    And 第二个事件版本为 1、actor 为 tester、payload 为 {x:1}
    And 事件目录应只有一个每日 jsonl 文件
    And 读取事件应按顺序返回 step.done、task.done

  Scenario: 新存储读取事件返回空数组
    Given 一个新的空存储
    When 读取全部事件
    Then 应返回空数组
