# GameMagic 论坛移植 —— 交付报告（feat）

> 任务：把 GTS-Play 论坛整包移植到 `D:\Github\GameMagic\packages\forum`，品牌换「游戏魔法 / GameMagic」，数据隔离为新空集合，管理员只有 `admin`。
> 交付物：`packages/forum`（src 80 / test 132 / cloudfunctions 2 / scripts 3）+ 方案 specs + e2e smoke。
> Ground truth：`笔记/项目文档/changes/2026-12-10-gamemagic-forum/solution.md`（557 行）+ `specs/*.feature`（6 份）。

## 一、根因（概要 + 关键代码）

这次不是修 bug，而是**移植 `feat`**；「根因」= 为什么不能把源包整体复制过来。三处硬冲突：

1. **账号体系**：源论坛的登录/注册全部依赖 GTS 单仓包 `backend/src/Main`，GameMagic 仓没有这个包，也没有游戏账号体系 → 直接复制会编译失败、登录整链不可用。而兄弟拍板 D2=B：**只 admin 能登录，注册彻底关闭**。
2. **数据会串**：源的集合名是 `forum_*`，与 GTS 生产论坛**同一个 CloudBase env**（`meta3d-local-9gacdhjl439cff76`）→ 不加前缀就是往 GTS 论坛的集合里写数据。
3. **`scripts/` 藏地雷**：源包 `scripts/cleanup-test-posts.ts` 对裸 `forum_posts` 执行 `.doc().remove()`，在共享 env 跑一次就**删掉 GTS 的帖子**。

```ts
// 源 src/store/authSlice.ts:3 —— GameMagic 无法解析
import * as Backend from 'backend/src/Main';
// loginUser/login 全走 Backend.isLoginSuccess / checkPassword / registerUser …

// 源 src/api/config.ts（移植前）—— 只有 _local 后缀，没有前缀，与 GTS 集合同名
export function getCollectionName(baseName: string): string {
    return IS_LOCAL_ENV ? `${baseName}_local` : baseName;   // forum_posts / forum_posts_local
}
```

## 二、实现（file:line + 新旧对照 + 关键代码）

### 2.1 数据隔离（D1）

- 旧：`getCollectionName('forum_posts')` → `forum_posts` / `forum_posts_local`
- 新：`packages/forum/src/api/config.ts:40-62` → `gm_forum_posts` / `gm_forum_posts_local`，**唯一出口**，业务文件仍只传逻辑名；测试环境熔断保留（解析出非 `_local` 名即 throw），另加 `{isLocal,testEnv}` 测试注入位。
- 9 个逻辑键（`src/types/index.ts:291-300`）+ 2 个 localStorage key（`i18n/language.ts:3` → `gm_forum_lang`、`App.tsx:35` → `gm_forum_priority_migration_done`）+ 存储前缀（`api/imageService.ts:61` → `gm-forum-images/`）全部收敛。
- 云函数侧（拿不到 DefinePlugin）：统一 `GM_FORUM_DB_ENV=prod|local`，**禁止**用 `envId.includes('local')` 判环境（GTS 已实锤会误判生产）。

```ts
// packages/forum/src/api/config.ts:46-60（现行）
const prefixed = baseName.startsWith('forum_') ? `gm_${baseName}` : baseName;
const isLocal = options.isLocal ?? IS_LOCAL_ENV;
const testEnv = options.testEnv ?? isTestEnv();
const name = isLocal ? `${prefixed}_local` : prefixed;
if (testEnv && !name.endsWith('_local')) throw new Error('[cloudbase] 测试环境禁止使用生产集合: ' + name);
```

### 2.2 单账号登录（D2=B + D7 + D10）

- 删：`pages/RegisterPage.tsx/.scss`、`registerUser`/`checkUsernameAvailability` thunk、`forum_remember_login`（原来会把**明文口令**存 localforage）、`backend` 依赖。
- 加：`src/api/adminAuth.ts` —— PBKDF2-HMAC-SHA256 **210000 轮**（Web Crypto 原生，无新依赖）+ 16 字节盐 + **常数时间比较**；盐/哈希/轮数由 webpack DefinePlugin 从 gitignored 的 `config/admin-auth.local.json` 注入，**明文不入仓、不入产物**。
- 首登幂等 upsert `gm_forum_users` 的 `admin` 记录（`role='admin'`），解决空库首启 `isAdminUser()` 为假（D10）。

```ts
// src/api/adminAuth.ts:96-105
export async function verifyAdminPassword(username: string, password: string): Promise<boolean> {
    if (username !== ADMIN_USERNAME) return false;                     // 只认 admin
    const { saltHex, hashHex, iterations } = getInjectedAdminAuth();
    if (!saltHex || !hashHex) return false;                             // fail-closed
    const derived = await deriveHashHex(password, saltHex, iterations);  // PBKDF2-SHA256 / 210000
    return constantTimeEqualHex(derived, hashHex);                       // 定长 XOR 累加比较
}
```

### 2.3 品牌 / 外链 / 云函数（D3 / D4 / D12 / D14）

- 「巨大娘」→「游戏魔法」、`GTS-Play`→`GameMagic`：src 内 0 残留（i18n 中英两份、SEO JSON-LD/Helmet、页面描述一并改）。
- 指向 GTS 的外链（游戏主域/Discord/QQ 群/开发者站/境内直连）整段删除：`Header.tsx` 的 `<nav>` 全删（D12），`src/config/links.ts` 删除，`public/index.html` 的「收回 gts-play.cn」跳转脚本删除，`BASE_PATH=''`、`publicPath:'auto'`（D13）。
- 云函数只留 2 个并改名：`cloudfunctions/gm-forum-notifications`、`cloudfunctions/gm-forum-search`（与共享 env 里 GTS 的同名函数零冲突）；mailer/translate/game-error-patrol 不移植（D3），`translateService` 以 `TRANSLATE_ENABLED=false` 短路（D14）。
- 搜索保持「云函数不可用即报错」，**不加客户端兜底**（D11）。

### 2.4 e2e 接统一框架（D6）

- 删掉源仓那条 GTS 仓内相对路径依赖（`meta3d-commonlib-ts/src/e2e/e2e-runner-lib.cjs`），改 `require.resolve('@gts/e2e-core/...')` 薄封装；`package.json`（root + 包内）用 `link:` 声明 `@gts/e2e-core`，防 `yarn install` 清掉手工 symlink。
- 端口段让开 GameMagic 的 43200-43209 → 用 **43210-43219**；smoke 场景 `test/e2e/scenarios/gm-forum-smoke.json`。

### 2.5 scripts 收敛（首审 🔴-1 的修复）

- 按 solution §1.5：**删 14 个 GTS 专用脚本**（含 `cleanup-test-posts.ts`、`setup-db.ts`、`create-indexes.ts`、`fix-*.js`、`deploy-forum-mailer-env.cjs`、`generate-prerender.js`、`verify-entry-redirect.mjs` 等）。
- 只留 3 个：`create-gm-collections.ts`（默认 dry-run，`--apply` 才写，`gm_forum_*`，**无任何 remove/清空**）、`create-gm-forum-indexes.ts`（同上）、`generate-admin-auth.ts`。
- 3 个被既有测试直接 import 的纯函数迁到 `test/helpers/{prerender,sitemap,deadNotifications}.ts`（删脚本 ≠ 丢用例）。

```ts
// scripts/create-gm-collections.ts:26-42 —— 逻辑名 + 唯一前缀出口；无 remove / 无清空
const LOGICAL_COLLECTIONS = ['forum_users','forum_tags','forum_posts','forum_comments','forum_search_index',
                            'forum_images','forum_likes','forum_notifications','forum_subscriptions'];
function getCollectionName(baseName: string): string {
    const prefixed = baseName.startsWith('forum_') ? `gm_${baseName}` : baseName;
    return IS_LOCAL ? `${prefixed}_local` : prefixed;      // gm_forum_posts / gm_forum_posts_local
}
// 写库仅一处：app.database.createCollectionIfNotExists(name)（幂等），--apply 才执行
```

```js
// cloudfunctions/gm-forum-notifications/index.js:20-27 —— 云函数侧集合名（拿不到 DefinePlugin）
const BASE = 'gm_forum_notifications';
const name = process.env.GM_FORUM_DB_ENV === 'local' ? BASE + '_local' : BASE;   // 禁 envId.includes('local')
```

## 三、测试（字面数据 + 关键测试代码：真实 import 生产模块 + 断言）

| 跑道 | 结果（调度方独立重跑） |
|---|---|
| 裸 jest `jest.config.ts` | `Test Suites: 24 passed, 24 total` / **`Tests: 160 passed, 160 total`** |
| cucumber `jest.cucumber.json` | `Test Suites: 32 passed, 32 total` / **`Tests: 272 passed, 272 total`** |
| 类型检查 | `npx tsrs -p packages/forum/tsconfig.json --noEmit` → **零输出，exit 0** |
| `test-quality-check --changed` | exit 0，`T11` 归 0（24 个改过的测试文件均有 `// test-change:` 理由声明） |
| e2e smoke | `Total: 6 / Passed: 6` → **`Result: PASSED`**，产物 `__runs__/<runId>/{manifest,meta,screenshot}` |

新增真实链路断言（不是断言「函数被调用」，而是断言**落库/解析结果**）。注意 import 的是**生产模块本体**，不是 mock：

```ts
// test/integration/forum-collection-isolation/forum-collection-isolation.steps.tsx:2-4 —— 真实 import 生产模块
import { COLLECTION_NAMES } from '../../../src/types';
import { getCollectionName } from '../../../src/api/config';

// :49-72
then(/^每个生产解析结果都应等于 "([^"]+)" 加逻辑名$/, (prefix) => {
    expect(productionNames).toHaveLength(9);
    LOGICAL_KEYS.forEach((key, i) => expect(productionNames[i]).toBe(prefix + key)); // gm_ + forum_*
});
and('生产集合名与 GTS 的 forum_* 集合零交集', () => {
    const gtsCollections = new Set<string>(GTS_COLLECTION_NAMES);     // 真实字面量，不是自身转换
    expect(productionNames.filter((n) => gtsCollections.has(n))).toEqual([]);
});
and('每个本地解析结果都应等于生产名加 "_local" 后缀', () => {
    LOGICAL_KEYS.forEach((key, i) => {
        expect(localNames[i]).toBe(productionNames[i] + '_local');
        expect(COLLECTION_NAMES[key]).toBe(localNames[i]);           // 模块加载期解析结果一致
    });
});
and('测试环境直接解析生产集合名应抛错', () => {
    LOGICAL_KEYS.forEach((key) => expect(() =>
        getCollectionName(key, { isLocal: false, testEnv: true })).toThrow(/测试环境禁止使用生产集合/));
});

// test/integration/forum-admin-login/forum-admin-login.steps.tsx:191-196 —— D10 真落库（去 mock）
and(/^gm_forum_users_local 中应存在 username "([^"]+)" 且 role "([^"]+)"$/, (username, role) => {
    const users = fakeStores[COLLECTION_NAMES.forum_users] || [];         // 观测点是 fake store 里真有一行
    expect(users.some((u) => u.username === username && u.role === role)).toBe(true);
});
```

空壳清理：源仓 8 套 `test/step-definitions/forum-{browse,bug-management,comment,image,like,mobile,post,tag}` 步骤体全是 `// TODO: implement`（**0 断言却计入 312 个通过**），已整套删除，并给出「被删文件 → 由哪套 integration 覆盖」对应表；cucumber 用例数 312 → 272 是**去假绿**，不是丢覆盖。

## 四、为何之前没发现

- **实现轮验收只核了「品牌 + backend 依赖 + 构建」**，没核 `scripts/` 白名单 → 整目录照搬，把会删 GTS 数据的脚本一起搬了。这是 brief 写了「scripts 仅 2 个保留」但验收命令没覆盖到的缝。
- **测试数好看掩盖了假绿**：312 个通过里含 8 套 0 断言空壳；我第一轮只看了「全绿」没看「哪些是真断言」。
- **specs 契约与测试覆盖面没对齐**：D10（首登 upsert）在 specs 里有、在实现里有，但测试把 `ensureAdminUser` mock 掉了 → 「有代码、有契约、无真测试」。

## 五、测试为什么没捕获这些问题（BDD 层 + E2E 层各自的原因）

- **BDD 层**：`.feature` 只覆盖了「登录成功/失败/非 admin/注册重定向」4 个场景，**缺 D10 落库场景**；且 steps 里把 `ensureAdminUser` mock 成 `mockResolvedValue(undefined)` → 观测点被抹掉，测试必然绿。另外 01/02/04/05 有契约无套件（04 发帖-评论、05 云函数降级）。
- **E2E 层**：smoke 只验「首页渲染 + 品牌 0 残留」，**不覆盖登录/发帖/评论**，所以登录链的问题它天然看不见；而 `scripts/` 的数据地雷属于「不运行就无害」的脚本，E2E 也不该覆盖它 —— 这类问题只能靠静态白名单门禁（见下）。
- **E2E 从未红过**（首跑即 `Result: PASSED`），所以本轮不存在「E2E 红 → BDD 反思」的回环；真正的缺口是 **BDD 断言弱 + 覆盖面窄**，已按下面第六节补。

## 六、如何避免与落实（含测试本身的改进：新增场景/门禁，点名文件）

1. **补 D10 真测试**：`test/integration/forum-admin-login/forum-admin-login.steps.tsx` 去掉 `ensureAdminUser` mock，改 `__setDBForTest` 注入内存 fake DB，断言真实落库（上面代码块）。RED→GREEN 时序证据落盘 `evidence/c1fix-red-green.md`（含 `Expected: true / Received: false` 原文）。
2. **补断言族**：新增 `test/integration/forum-collection-isolation/`（9 族逐条 + 真实字面量交集 + 熔断回归）、`test/integration/forum-post-comment/`（发帖→时间倒序列表→评论落 `gm_forum_comments_local`、空库 `total=0`）、`forum-notification` 补「云函数不可用 → 逐条降级仍标已读，断言最终 `isRead===true`」。
3. **删空壳**：8 套 0 断言 step-definitions 整套删除（不再计入通过数）。
4. **静态白名单门禁**：`scripts/` 只允许 3 个文件，且 `grep "remove()"` 必须 0（本次验收命令，已写进 brief 判据）；首审/复审都把这条列为必答专项。
5. **测试声明门禁**：24 个改动过的测试文件全部补 `// test-change: <理由>`，`test-quality-check --changed` 的 T11 归 0（防「改期望值迁就实现」）。
6. **交付声明口径修正**：品牌残留 grep 只在产品路径（`src/public/scripts/cloudfunctions/dist`）要求 0；`test/` 内允许旧品牌出现，但仅限「断言 0 次出现」的负断言上下文 —— 避免上次出现「为了让 grep 变 0 把 `巨大娘` 拆成 `'巨'+'大娘'`」这种为门禁改断言的反模式。

## 七、M 阶段验收清单（对象全名 + 步骤 + 可观察预期 + N/A 原因）

环境：主仓 `D:/Github/GameMagic/packages/forum`，`yarn dev` → `http://localhost:8094`；口令见 `D:/Github/GameMagic/.tmp/gm-forum-admin-password.txt`（哈希在 gitignored 的 `config/admin-auth.local.json`）。

| # | 对象全名 | 步骤 | 可观察预期 |
|---|---|---|---|
| 1 | 首页 `HomePage` | 打开 `http://localhost:8094/` | 标题/正文出现「游戏魔法」，**无「巨大娘」「gts-play.cn」**；`/` 列表为空（新集合） |
| 2 | 登录页 `LoginPage` + `adminAuth` | 用 admin + 口令登录 | 登录成功；错口令提示「密码错误」；任意非 admin 用户名被拒；**页面无「注册」入口**，直接访问 `#/register` 被重定向到 `#/login` |
| 3 | 发帖页 `PostNewPage` | 发一条测试帖（选标签 `bug`/`讨论`） | 帖子出现在首页，**按时间倒序**；集合写入 `gm_forum_posts_local`（可在 CloudBase 控制台核对） |
| 4 | 评论 `CommentSection` | 在帖子下评论一条 | 评论即时出现；落 `gm_forum_comments_local` |
| 5 | 标签页 `TagPostsPage` | 点标签 `bug` | 只显示该标签帖子；计数与首页一致 |
| 6 | 通知 `NotificationBell` | 登录后看铃铛 | 未读数/列表可打开；「全已读」依赖未部署的 `gm-forum-notifications` → **预期失败**（已登记 known-gap，D11 不加兜底） |
| 7 | 搜索 `SearchPage` | 搜任意词 | **预期报错/空态**（`gm-forum-search` 未部署，`[FUNCTIONS_NOT_FOUND]`）；这是 D11 的既定行为，不是缺陷 |
| 8 | SEO / 品牌 | 查看 `<title>` 与页面 meta | 全为「游戏魔法 / GameMagic」 |
| 9 | 身份边界（N/A 说明） | — | 登录态是前端 Redux + localforage，devtools 可伪造；真正写权限边界在 CloudBase 集合安全规则，**本任务不改**（已写风险） |

## 八、泛化检查（关联面：同类族 × 本次参数是否都生效）

| 族 | 是否生效 | 证据 |
|---|---|---|
| 9 个 DB 集合（users/tags/posts/comments/search_index/images/likes/notifications/subscriptions） | ✅ 全族 | `src/types/index.ts:291-300` 全经唯一出口；`forum-collection-isolation` 逐族 `toBe('gm_'+key)` |
| 2 个 localStorage key（`forum_lang`、`forum_priority_migration_done`） | ✅ 全族 | `i18n/language.ts:3`、`App.tsx:35` |
| 存储前缀（图片 `forum-images/`） | ✅ | `api/imageService.ts:61` → `gm-forum-images/` |
| 2 个云函数（notifications / search） | ✅ 全族改名 + 集合名走 `GM_FORUM_DB_ENV` | `cloudbaserc.json`、`cloudfunctions/*/index.js`、前端 `callFunction` 名 |
| 品牌族（页面/SEO/i18n/JSON-LD/admin 显示名） | ✅ 全族 | 产品路径 grep `巨大娘|gts-play|GTS-Play` = 0；`ADMIN_DISPLAY_NAMES` 仅 admin「开发团队」，`paozigongsi` 整条删除 |
| 外链族（游戏主域/Discord/QQ群/开发者站/BASE_PATH/publicPath/index.html 跳转） | ✅ 全族 | `Header.tsx` `<nav>` 删除、`links.ts` 删除、`public/index.html` 跳转段删除、`BASE_PATH=''` |
| 注册入口族（页面/路由/导航/登录页链接/thunk/依赖/i18n 引用/e2e block/测试） | ✅ 全族（9 落点） | grep `registerUser|checkUsernameAvailability` = 0；`/register` 重定向用例；Header 无注册入口用例 |

## 自动 E2E 验证回环（场景 gm-forum-smoke）

- 场景文件：`packages/forum/test/e2e/scenarios/gm-forum-smoke.json`（`browser → navigate / → waitText 游戏魔法 → title 断言 → evaluate jrn=0;gts=0 → screenshot`）。
- 命令：`node test/e2e/run-regression.cjs --scenarios gm-forum-smoke`（框架 = `@gts/e2e-core` 薄封装，端口段 43210-43219）。
- 本轮结论：**`Result: PASSED`（6/6）**，runId `20261210-053334-949-gm-forum-smoke-a750ca`，产物含 `manifest.json / meta.json / screenshots/gm-forum-smoke.png`。
- 轮次口径：`--round 1`（首次交付，不要求 E2E 红绿双向）；E2E 本轮**未出现过红**，故无「E2E 红 → 回 BDD」的闭合动作；BDD 侧的缺口（D10 被 mock、覆盖面窄）已在第六节按审核意见补齐并给 RED→GREEN 证据。

## 风险与已知缺口（交付即公开）

1. 身份是前端态（Redux + localforage），devtools 可伪造 → 真正写边界在 CloudBase 集合安全规则，本任务不改。
2. admin 口令哈希随 bundle 分发，可离线爆破 → 单管理员 + 强口令下是「UI 门禁」，非服务端鉴权。
3. `gm-forum-search`/`gm-forum-notifications` 未部署 → 搜索报错、通知「全已读」失败（D11 决定不加兜底）。
4. 邮件日报 / 中文翻译未移植（D3/D14），`TRANSLATE_ENABLED=false`。
5. 指向 GTS 的外链已全删，GameMagic 自己的站点/社区地址待兄弟给。
6. 9 个 `gm_forum_*` 生产集合尚未创建（本轮只建了 `_local` 九个并回读确认）；线上启用前需跑 `create-gm-collections.ts --apply`。

## 九、部署（C3）

| 项 | 值 |
|---|---|
| 托管 | CloudBase hosting（同 env `meta3d-local-9gacdhjl439cff76`），cloudPath = **`gm_forum/`** |
| 线上地址 | `https://meta3d-local-9gacdhjl439cff76-1302358347.tcloudbaseapp.com/gm_forum/` |
| 生产集合 | 9 个 `gm_forum_*`（`users/tags/posts/comments/search_index/images/likes/notifications/subscriptions`）已建 + ACL `CUSTOM / {"read":true,"write":true}` + 9 个预设分类已 seed |
| 云函数 | `gm-forum-search`、`gm-forum-notifications` 已部署，`GM_FORUM_DB_ENV=prod`（runtime 继承 `Nodejs10.15`，代码已核无 Node10 不支持的语法） |
| 构建 | `BASE_PATH` 改为 `/gm_forum`（分享链接前缀），`publicPath:'auto'` 未动；产物 `dist/js/main.ee67badb.js` |
| 线上验收 | HTTP 200；标题/正文「游戏魔法」、`巨大娘/gts-play` 0 命中；9 个分类全部渲染；搜索返回「找到 0 条结果」且**无 FUNCTIONS_NOT_FOUND**（生产集合为空，属预期） |

> 本地 dev-server 已停（用完即杀）。线上与本地数据集分离（`gm_forum_*` vs `gm_forum_*_local`）。
