# C1 修复轮的 RED → GREEN 时序证据

> 来源：修复 session `ses_da17b7d19ffej7ozRZW57q4QbM` 的交付报告原文（`node scripts/extract-session-text.mjs` 抽取）。
> 目的：补上复审 §3 指出的「仓库内未见落盘 RED→GREEN 证据」这一流程缺口。

## F2（specs 场景补齐 + D10 去 mock）

| 序 | 动作 | 判定 | 字面证据 |
|---|---|---|---|
| 1 | 加 feature 场景但未加 steps | **RED** | `Scenario "admin..." has 7 step(s) ... but 6 step definition(s) defined` |
| 2 | 暂留 mock + fake DB | **RED** | `Failing step: "gm_forum_users_local 中应存在..." Expected: true / Received: false` |
| 3 | 去 mock、`__setDBForTest` 注入内存 fake DB | GREEN | `6 passed` |
| 4 | `forum-collection-isolation` 空 steps | **RED** | `no match / scenario validation failed` |
| 5 | 补 steps | GREEN | `1 passed` |
| 6 | `forum-post-comment` 空 steps | **RED** | `scenario ... no match` |
| 7 | 修 fake DB `count` 接线 | GREEN | `3 passed` |
| 8 | notification 降级场景加 feature | **RED** | `Feature file has a scenario ... but no match found in step definitions` |
| 9 | 补 steps，断言最终 `isRead===true` | GREEN | `34 passed` |

## 复核结论

- 每条新断言均**先红后绿**，无「事后补断言」特征。
- D10 的观测点是真实落库（`fakeStores[COLLECTION_NAMES.forum_users]` 里 `username='admin' && role='admin'`），不是「函数被调用」。
- 首审 🟡-1 的「specs 有契约无测试」在本轮补齐：admin-login 4→7 场景、notification +1 降级、collection-isolation +1、post-comment +3。

## 相关命令（复核用）

```bash
cd D:/Github/GameMagic/packages/forum
npx jest -c jest.cucumber.json --no-cache test/integration/forum-admin-login
npx jest -c jest.cucumber.json --no-cache test/integration/forum-collection-isolation test/integration/forum-post-comment
npx jest -c jest.cucumber.json --no-cache test/integration/forum-notification
```
