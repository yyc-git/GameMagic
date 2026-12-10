# GameMagic 论坛移植 · Delta Specs 索引

> 变更目录：`笔记/项目文档/changes/2026-12-10-gamemagic-forum/`
> 对应方案：`../solution.md`
> 全部场景为 **中文 Gherkin**，断言可证伪：具体值 / 文件名 / 数量 / 关键字 0 命中。
> 🔴 本目录只描述「实现完成后必须为真」的验收，不含实现代码。

## 1. feature 文件与执行跑道

| feature | 覆盖组 | 执行跑道 | 说明 |
|---|---|---|---|
| `01-brand.feature` | ① 品牌 | jest 裸跑道（jsdom 渲染断言） | 渲染页面断言标题/站点名/关键字 0 残留，非读源码 |
| `02-collections.feature` | ② 集合名 | jest cucumber 跑道（纯函数） | 直调 `getCollectionName()` / `COLLECTION_NAMES` |
| `03-admin-login.feature` | ③ admin 登录 | jest cucumber 跑道 | 注入测试用 salt/hash；断言登录态 + 注册入口不存在 |
| `04-post-comment.feature` | ④ 发帖/评论 | jest cucumber 跑道（内存假 DB） | 只写 `gm_forum_*_local`，禁真实线上集合 |
| `05-notifications.feature` | ⑤ 通知/已读 | jest cucumber 跑道（内存假 DB / mock 云函数） | 含云函数不可用时的逐条降级 |
| `06-e2e-smoke.feature` | ⑥ e2e smoke | `@gts/e2e-core`（`yarn e2e:forum`） | `.feature` 是规格记录；可执行物是 `test/e2e/scenarios/gm-forum-smoke.json` |

## 2. 执行命令（实现轮）

```bash
cd packages/forum

# 裸 jest 跑道（*.test.{ts,tsx}）
yarn test

# BDD 跑道（*.steps.{ts,tsx}）
yarn test:bdd

# 只看某套件
npx jest -c jest.cucumber.json test/integration/forum-collection-names --no-cache

# E2E（需先起论坛本地服务；端口段 43210-43219）
yarn e2e:forum
```

- 判据：jest 看 `Test Suites: N passed` / `Tests: M passed`；E2E 看日志 `Result: PASSED`，都**不是只看 exit code**。
- `01-brand` 与其余 BDD 套件是两条独立跑道：`01-brand` 若写成 `.test.tsx` 就只进裸 jest；其余 `.steps.tsx` 只进 cucumber。交付报告必须写明哪条跑道覆盖哪个 suite（禁写「两条跑道全覆盖」）。
- 新增测试一律 `.feature + .steps.tsx`，禁止新增 `test/integration/**/*.test.tsx`（T9 门禁）。

## 3. 断言纪律

1. **禁源码文本断言**（T3）：品牌残留用渲染后的 `document.title` / `document.body.textContent` 统计，不 `readFileSync` 源码。
2. **禁软措辞**：不写「正常工作」「无异常」「正确显示」；写具体值/数量/文件名。
3. **Given 不断言**：环境搭建放 Given，断言只在 Then。
4. **测试环境熔断**：任何写库场景只允许 `gm_forum_*_local`；jest 下若解析出生产名必须 throw（`02-collections` 直接固化这条）。
5. **每个 Then 能回答「删掉哪行实现会变红」**。

## 4. 与 solution.md 的对应

| spec | solution 章节 |
|---|---|
| 01-brand | §4 品牌替换清单、§5 外链 |
| 02-collections | §2 集合与命名、§2.3 云函数 env |
| 03-admin-login | §3 账号与登录、§7.3 backend 移除 |
| 04-post-comment | §2 集合、§7 本地跑通 |
| 05-notifications | §6 云函数与已知缺口 |
| 06-e2e-smoke | §8.3 e2e core 接入 |

## 5. 已知不覆盖（非缺陷，写进交付报告）

- CloudBase 真实安全规则、匿名写权限：本任务不改、不测。
- 邮件/翻译：D3 不移植，无对应场景。
- 搜索云函数未部署时的「错误态」：`06` 不把搜索当主判据；`s4-search` 场景在未部署时标 `known-gap`。
- 身份伪造：前端态可被 devtools 注入；`03` 只测正常登录/拒绝路径，不把「伪造必然失败」写成断言（当前实现做不到）。
