# GameMagic 论坛移植方案（2026-12-10）

> 仓库：`D:\Github\GameMagic`
> 源仓（只读）：`D:\Github\GTS-Play\packages\forum`
> 目标目录：`D:\Github\GameMagic\packages\forum`
> 性质：**纯方案轮**。本文只描述清单、契约、改造点与验收，**不含任何业务实现代码**。
> 继承事实：沿用 brief §2 已核实到 `file:line` 的 18 条结论，本轮**只查证了 3 处新口径**（见 §0.1），其余不重查。
> 🔴 本轮不跑 `yarn build` / `yarn test` / `tsc`，不碰 `src/`、`test/`、`package.json`、云函数、不执行任何 `git` 命令。

---

## 0. 本轮查证结论（与继承上下文的差异）

### 0.1 三处实读修正（brief 要求「先单独报告疑似过期」）

| 继承条 | brief 原表述 | 本轮实读现状 | 处理 |
|---|---|---|---|
| #8 | `forum-search` 云函数**不存在** → 搜索必 throw | **存在源码**：`packages/forum/functions/forum-search/{index.js,searchLogic.js,search-core.js,package.json}`（在 `functions/` 而非 `cloudfunctions/`，由 `scripts/sync-search-core.mjs` 生成 `search-core.js`） | D3 的「移植 forum-search」可执行：从 `functions/forum-search/` 移植，**不是无源可移** |
| #3 | `forum_lang` / `forum_mail_log` / `forum_priority_migration_done` 是「集合名字面量」 | `forum_lang` 与 `forum_priority_migration_done` 是 **localStorage key**（`src/i18n/language.ts:3`、`src/App.tsx:36`），不是 DB 集合；仅 `forum_mail_log` 是真实集合（`src/api/adminNotifyMail.ts:70`、`cloudfunctions/forum-mailer/template.js:86`） | §2 只对**真实集合**做 `gm_forum_*` 改造；localStorage key 按 §2.5 决定 |
| #15 | GameMagic `test/e2e/lib/e2e-runner-lib.cjs` 与 `e2e-helpers.cjs` 只是 re-export | `test/e2e/lib/e2e-runner-lib.cjs`、`test/e2e/lib/run-bundle.cjs` 是 re-export；`test/e2e/e2e-helpers.cjs` re-export 到 core；**`test/e2e/lib/e2e-helpers.cjs` 不存在** | 论坛 E2E 薄封装按实际结构：`e2e-runner.cjs` 引 `./lib/e2e-runner-lib.cjs`，helpers 引根 `@gts/e2e-core/e2e-helpers.cjs` |

### 0.2 新增发现（会影响方案，不属于「过期」）

1. **`@gts/e2e-core` 没有写进任何 `package.json`**：`D:/Github/GameMagic/node_modules/@gts/e2e-core` 是手工 symlink（`ls -la` 指向 `/d/Github/gts-e2e-core`），root/子包依赖里均无 `e2e-core` 字样。→ `yarn install` 有概率清掉该 symlink，必须在 §9/§10 处理。
2. **论坛三条 jest 配置都引用 GTS 仓根 `scripts/jest-global-setup.cjs` / `jest-global-teardown.cjs`**（`jest.config.ts:3-4`、`jest.cucumber.json:2-3`、`jest.config.json:3-4`、`jest.seo.config.js:5-6`），而 GameMagic 没有这套全机互斥锁脚本。→ 移植时要么删掉这两个字段，要么把 mutex 脚本一并搬入包内（§7.4 定删）。
3. **`webpack.config.js` require 了 `copy-webpack-plugin`（`:5`）但 `package.json` 未声明该依赖**（GTS 靠 root 提升）。→ 移植必须补进 devDependencies，否则 GameMagic 独立安装后 build 直接失败（§7.3）。
4. **`functions/forum-search/index.js` 把集合名写死为 `forum_posts`（`:17`）且没有 `FORUM_DB_ENV`**，与 `cloudfunctions/forum-notifications`（有 `FORUM_DB_ENV`）口径不一致。→ §6 统一用 `GM_FORUM_DB_ENV`。

---

## 1. 移植与改造清单（源 → 目标逐条）

目标根：`D:/Github/GameMagic/packages/forum/`（当前不存在，✅ 已确认）。
动作定义：**C**=原样复制，**M**=复制后需改，**X**=不移植（给理由）。

### 1.1 `src/`（实读 84 个文件：ts/tsx/scss/css/json）

| 源路径 | 目标路径 | 动作 | 说明 |
|---|---|---|---|
| `src/index.tsx` | 同名 | C | `__FORUM_STORE__` 注入保留（E2E 用） |
| `src/App.tsx` | 同名 | M | 删 `/register` 路由（改 `<Navigate to="/login" replace/>`）；删 RegisterPage import；`forum_priority_migration_done` key 改名（§2.5） |
| `src/api/config.ts` | 同名 | M | `ENV_ID` 不变；`getCollectionName` 加 `gm_forum_` 前缀映射；`BASE_PATH` 改空（§5.3） |
| `src/api/cloudbase.ts` | 同名 | C | env 仍为 `meta3d-local-9gacdhjl439cff76`（D1）；匿名登录保留 |
| `src/api/forumService.ts` | 同名 | M | `callFunction` 名改 `gm-forum-notifications`；删 `adminNotifyMail` import/call；`isAdminUser`/`getAllAdminUsernames` 读新集合 |
| `src/api/searchService.ts` | 同名 | M | `callFunction` 名 `forum-search`→`gm-forum-search`（`:35`） |
| `src/api/imageService.ts` | 同名 | C | 上传路径 `forum-images/` 建议改 `gm-forum-images/`（§2.6） |
| `src/api/adminNotifyMail.ts` | — | **X** | D3 不移植 mailer；删除后同步删 `forumService.ts` 调用点 |
| `src/api/translateService.ts` | 同名 | M | D3 不移植 translate；加 `TRANSLATE_ENABLED=false` 短路（§6.4），不发死请求 |
| `src/types/index.ts` | 同名 | M | `COLLECTION_NAMES` 9 项键名改 `gm_forum_*`（`:291-300`） |
| `src/constants.ts` | 同名 | M | `MODERATOR_USERNAMES=['admin']`；删 `paozigongsi`；`ADMIN_DISPLAY_NAMES` 仅留 admin（§3/§4） |
| `src/config/links.ts` | — | **X** | D4 外链全去；文件整体删除（§5.2） |
| `src/i18n/index.ts` / `enums.ts` / `language.ts` / `useForumI18n.ts` | 同名 | M/C | 品牌替换（§4）；`forum_lang` key 改名（§2.5）；key 枚举保留 |
| `src/components/layout/Header.tsx` | 同名 | M | 删 4 个外链导航 + 注册按钮（§5.1） |
| `src/components/seo/JsonLd.tsx` / `PageHelmet.tsx` | 同名 | M | 品牌替换（§4） |
| `src/components/**` 其余（comment/editor/notification/post/search/tag/common） | 同名 | C | 除品牌字面量外原样 |
| `src/pages/HomePage/PostDetail/PostEdit/PostNew/Search/TagPosts/User/Login` | 同名 | M | 品牌替换；LoginPage 删「注册」链接；Register 相关校验删除 |
| `src/pages/RegisterPage.tsx` / `.scss` | — | **X** | D2 关闭注册 |
| `src/scripts/replaceHttpToHttps.ts` | — | **X** | GTS 存量数据迁移脚本，新空集合无数据 |
| `src/store/authSlice.ts` | 同名 | M | 去 `backend/src/Main`；登录改 PBKDF2 校验（§3）；删 `registerUser`/`checkUsernameAvailability` |
| `src/store/forumSlice.ts` / `index.ts` / `hooks.ts` | 同名 | C | 原样 |
| `src/styles/global.scss` / `src/hooks/**` / `src/utils/**` | 同名 | C | 原样（品牌字面量按 §4 逐条处理） |

> `src/` 统计：**84 文件** → 需改约 **30**、原样约 **52**、不移植 **2~5**（RegisterPage×2、adminNotifyMail、links、replaceHttpToHttps）。

### 1.2 `test/`（实读 167 个文件，排除 `test/e2e/__runs__/`）

| 类别 | 动作 | 说明 |
|---|---|---|
| `test/helpers/styleMock.ts`、`fileMock.ts`、`setup.ts`、`test/utils/*` | C | 基础 mock 保留 |
| `test/helpers/backendMock.ts` | **X** | 无 `backend` 包；且其导出与 `authSlice` 所需不一致 |
| `test/integration/**` 业务套件（bug-status / discussion / notification / like / priority / search / seo / share / comment / paste / pinned / read-status / clear-comments / last-editor / all-exclude / edit-contentlang / header-search / suggestion） | C/M | 保留；品牌断言按 §4.2 改；`gm_forum_*` 断言按 §2 改 |
| `test/integration/forum-discord-nav`、`forum-qq-group-nav` | **X** | D4 删 Discord/QQ 外链 |
| `test/integration/forum-game-login` | **X** | D2 改为 admin-only；由新 suite `forum-admin-login` 取代 |
| `test/integration/forum-register-hint` | **X** | D2 关闭注册 |
| `test/integration/forum-translate-tokenhub` | **X** | D3 不移植 translate |
| `test/unit/forum-admin-notify-email.*`、`forum-mailer-bug-alert.*` | **X** | D3 不移植 mailer |
| `test/features/forum-auth.feature`、`test/step-definitions/forum-auth.steps.tsx` | **X→重写** | 改为 `forum-admin-login.feature` |
| `test/features/forum-deploy-assets.feature` + steps | M | 去 `gts-play.cn`，改本地 `publicPath` 断言 |
| `test/features/forum-username-translation.*` | M | 删 `paozigongsi` 场景 |
| `test/unit/**` 其余纯逻辑（postPriority 等） | C/M | 保留；集合/品牌相关断言同步 |
| `test/e2e/**` | 选择性移植 | 见 §8.4；**排除 `test/e2e/__runs__/`** |

> `test/` 统计：**保留约 150**、删（X）约 **17**（含 mailer/translate/discord/qq/login/register 及对应 steps/features）、E2E 诊断目录与 `__runs__` 不移植。

### 1.3 `cloudfunctions/`（4 个 → 移植 2 个并改名）

| 源 | 目标 | 动作 |
|---|---|---|
| `cloudfunctions/forum-notifications/` | `cloudfunctions/gm-forum-notifications/` | **M**：目录/`package.json` name、`COLLECTION='gm_forum_notifications'`、env 改 `GM_FORUM_DB_ENV` |
| `functions/forum-search/` | `cloudfunctions/gm-forum-search/` | **M**：目录/`package.json` name、`COLLECTION='gm_forum_posts'`、加 `GM_FORUM_DB_ENV`；`search-core.js` 原样（生成物） |
| `cloudfunctions/forum-mailer/` | — | **X**：D3，需 SMTP 凭据 |
| `cloudfunctions/forum-translate/` | — | **X**：D3，需 TokenHub 凭据 |
| `cloudfunctions/game-error-patrol/` | — | **X**：GTS 游戏错误源，GameMagic 无此数据 |

### 1.4 配置文件

| 源 | 目标 | 动作 |
|---|---|---|
| `webpack.config.js` | 同名 | **M**：`publicPath`（§7.1）、补 `copy-webpack-plugin` 依赖、DefinePlugin 增 admin 哈希常量（§3.2） |
| `webpack.config.devserver.js` | 同名 | C（端口 8094 保留） |
| `jest.config.ts` | 同名 | **M**：删 `globalSetup/globalTeardown`（GTS 根路径）、删 `^backend/src/Main$` mapper |
| `jest.cucumber.json` | 同名 | **M**：同上；保留 `.steps` 跑道 |
| `jest.config.json`（存量为 SEO/冗余） | 不移植 | 与 `jest.config.ts` 重复，留一条跑道即可 |
| `jest.seo.config.js` | 不移植 | 依赖 GTS 根 mutex；SEO 用例已含在 `jest.config.ts` 跑道 |
| `tsconfig.json` | 同名 | C（独立 include `src,test`；root 不扫，§7.5） |
| `package.json` | 同名 | **M**：删 `backend`、删 `verify:entry`、补 `copy-webpack-plugin`、补 `@gts/e2e-core` link（§7.2） |
| `cloudbaserc.json` | 同名 | **M**：只留 2 函数；`GM_FORUM_DB_ENV`（§6） |
| `delete_test_posts.js` / `test.json` / `.tmp/` | 不移植 | GTS 临时/测试残留 |

### 1.5 `public/` 与 `scripts/`

| 源 | 目标 | 动作 |
|---|---|---|
| `public/index.html` | 同名 | **M**：删「非主域收回 gts-play.cn」整段脚本（§5.4） |
| `public/favicon.ico` | 同名 | C |
| `public/robots.txt` | 同名 | C（内容按 §4 品牌核对） |
| `scripts/setup-db.ts` | `scripts/create-gm-collections.ts` | **M**：建 9 个 `gm_forum_*` 集合（可选手工步骤，本轮不执行） |
| `scripts/create-forum-indexes.ts` / `create-indexes.ts` | `scripts/create-gm-forum-indexes.ts` | **M**：索引建到新集合 |
| `scripts/fix-*.js` / `backfill-sortScore.ts` / `cleanup-test-posts.ts` / `deadNotifications.cjs` / `deploy-forum-mailer-env.cjs` / `generate-prerender.js` / `generate-sitemap.js` / `setup-cors.*` / `verify-entry-redirect.mjs` / `create-game-error-collections.cjs` | — | **X**：GTS 存量/邮件/跳转域专用 |

### 1.6 明确排除

`dist/`、`node_modules/`、`test/e2e/__runs__/`、`.tmp/`、`functions/forum-search` 以外的 GTS 私有生成物。

---

## 2. 集合与命名改造点

### 2.1 `gm_forum_*` 映射表（唯一出口 = `getCollectionName()`）

| 逻辑键 | 生产集合 | 本地/测试集合 |
|---|---|---|
| `forum_users` | `gm_forum_users` | `gm_forum_users_local` |
| `forum_tags` | `gm_forum_tags` | `gm_forum_tags_local` |
| `forum_posts` | `gm_forum_posts` | `gm_forum_posts_local` |
| `forum_comments` | `gm_forum_comments` | `gm_forum_comments_local` |
| `forum_search_index` | `gm_forum_search_index` | `gm_forum_search_index_local` |
| `forum_images` | `gm_forum_images` | `gm_forum_images_local` |
| `forum_likes` | `gm_forum_likes` | `gm_forum_likes_local` |
| `forum_notifications` | `gm_forum_notifications` | `gm_forum_notifications_local` |
| `forum_subscriptions` | `gm_forum_subscriptions` | `gm_forum_subscriptions_local` |

实现口径（**集中一处**，禁止散落字面量）：
- `COLLECTION_NAMES` 仍是唯一消费入口，值改为 `getCollectionName('forum_posts')` 等，但 `getCollectionName` 内部先加前缀：
  `baseName` 若已以 `forum_` 开头 → 返回 `gm_${baseName}`，再按 `IS_LOCAL_ENV` 加 `_local`。
- 熔断保留（`src/api/config.ts:42-44`）：测试环境解析结果不以 `_local` 结尾即 `throw`。
- **不**在其它业务文件写 `'gm_forum_posts'` 字面量；如需直连（脚本/云函数）另走各自 helper。

### 2.2 非 `COLLECTION_NAMES` 的真实集合字面量

| 字面量 | 现状位置 | 处理 |
|---|---|---|
| `forum_mail_log` | `src/api/adminNotifyMail.ts:70`、`cloudfunctions/forum-mailer/template.js:86` | 整条链路不移植（D3），无改造 |
| `forum_posts`（云函数写死） | `functions/forum-search/index.js:17` | 移植后改 `gm_forum_posts`（§6.2） |
| `forum_notifications`（云函数写死） | `cloudfunctions/forum-notifications/index.js:20` | 移植后改 `gm_forum_notifications`（§6.2） |

### 2.3 云函数侧集合名（拿不到 `__IS_LOCAL__`）

沿用 GTS `FORUM_DB_ENV` 的教训（云函数环境没有 webpack DefinePlugin，也没有可靠的 envId 判据——生产 envId 字面就含 `local`）：

- 统一变量 **`GM_FORUM_DB_ENV`**，取值 `prod|local`，默认 `prod`。
- 前缀固定 `gm_`，本地再加 `_local`：

```
BASE = 'gm_forum_notifications'  // 或 gm_forum_posts
name = GM_FORUM_DB_ENV === 'local' ? BASE + '_local' : BASE
```

- `cloudbaserc.json` 两函数 `envVariables.GM_FORUM_DB_ENV` 显式写 `"prod"`；本地联调由开发者临时置 `local`（不写进生产配置）。
- 禁止用 `envId.includes('local')` 判环境（GTS 已实锤会误判生产）。

### 2.4 存储路径

- 图片上传 `cloudPath` 前缀 `forum-images/` → `gm-forum-images/`（`src/api/imageService.ts:42-80`），与 GTS 存储目录隔离。
- 其余集合内无「前缀字段」，不需要数据迁移（新空集合）。

### 2.5 localStorage key（不是集合，但决定隔离）

| key | 位置 | 处理 |
|---|---|---|
| `forum_lang` | `src/i18n/language.ts:3` | 改为 `gm_forum_lang`（避免同源下与 GTS 论坛串语言） |
| `forum_priority_migration_done` | `src/App.tsx:36` | 改为 `gm_forum_priority_migration_done` |
| `ForumLoginedUserName` / `LoginedUserName` | `src/store/authSlice.ts:67,71` | 保留原名（forum 专属登录态 / 读取 GameMagic 游戏登录态的能力保留，但只认 `admin`，§3） |
| `forum_remember_login` | `src/pages/LoginPage.tsx:21,42` | **删除**：不再持久化明文口令（D7 残留风险） |

### 2.6 集合创建

新环境 9 个 `gm_forum_*` 集合需先存在（CloudBase 控制台或 `scripts/create-gm-collections.ts`）。本轮**不执行**任何线上写操作（D5）；实现轮默认先建 `_local` 集合并只做本地联调。

---

## 3. 账号与登录改造（D2=B + D7）

### 3.1 目标形态

- **只有 `admin` 能登录**；注册入口彻底关闭。
- 身份仍是**前端态**（Redux `authSlice` + localforage），可被 devtools 伪造；**真正写权限边界在 CloudBase 集合安全规则**（本任务不改）。
- 管理员口令**不明文入库/入仓/入产物**；只存 PBKDF2「盐 + 哈希 + 迭代数」，构建期注入。

### 3.2 口令哈希的生成与注入（D7）

真值来源（**gitignored**）：
```
packages/forum/config/admin-auth.local.json   # 不入库
{ "username": "admin", "saltHex": "<32 hex>", "hashHex": "<64 hex>", "iterations": 210000 }
```
生成脚本（实现轮写 TS，`tsx` 运行）：读 `GM_ADMIN_PASSWORD` 环境变量 → `PBKDF2-HMAC-SHA256(password, salt, iterations, dkLen=32)` → 写上述 JSON。

强度参数（**必须写死进方案**）：

| 参数 | 取值 | 说明 |
|---|---|---|
| KDF | PBKDF2-HMAC-SHA256（Web Crypto `deriveBits`） | 浏览器原生，无新依赖 |
| 盐 | 16 字节随机（`crypto.getRandomValues`），存 hex | 每实例一次 |
| 迭代 | **210000**（可经注入常量上调；OWASP 现代建议 600000，按浏览器实测取上限） | 与 OWASP 2023 SHA-256 基线，本地低配机可接受 |
| 派生长度 | 32 字节 | 与 hashHex 对齐 |
| 比较 | 定长常数时间比较（逐字节 XOR 累加） | 防时序（低价值但做） |

构建期注入（`webpack.config.js` DefinePlugin，读环境变量，**不读明文**）：
```
__GM_ADMIN_SALT__, __GM_ADMIN_HASH__, __GM_ADMIN_ITER__
```

> 🔴 **残留风险（必须写进交付报告与 §11）**：盐 + 哈希随 bundle 分发，拿到产物的任何人都可离线暴力破解；只有单管理员且口令熵足够时才是可接受的「UI 门禁」，**不是服务端鉴权**。真正的数据写边界仍是 CloudBase 安全规则。

### 3.3 登录校验流程（前端）

1. `LoginPage` 只接受用户名 `admin`（输入其它用户名直接拒绝）。
2. 调 `verifyAdminPassword(username, password)`：
   - 校验 username === `admin`；
   - 用注入的 salt/iter 派生 `hash`；
   - 与注入的 `__GM_ADMIN_HASH__` 常数时间比较。
3. 成功：
   - `localforageStore.setItem('ForumLoginedUserName','admin')`；
   - 派发 `setUser({username:'admin'})`；
   - **首次登录 upsert** `gm_forum_users` 的 `admin` 记录：`{ username:'admin', role:'admin', ... }`（幂等），解决新空集合 `isAdminUser()` 首次为假的问题（§3.5）。
4. 失败：`message.error('密码错误（Password is wrong）')`，不写任何持久态。
5. `initAuth`：只从 localforage 读 `ForumLoginedUserName`，且**只认 `admin`**；读到其它用户名一律视为未登录（防止旧 GTS 登录态串入）。

### 3.4 关闭注册的落点清单（缺一不合格）

| # | 落点 | 具体动作 |
|---|---|---|
| 1 | 页面 | 删 `src/pages/RegisterPage.tsx` + `.scss` |
| 2 | 路由 | `src/App.tsx:64` `/register` → `<Navigate to="/login" replace />`（或直接删路由，未匹配走 `*`） |
| 3 | 导航 | `src/components/layout/Header.tsx:238-240` 删除注册按钮 |
| 4 | 登录页 | `src/pages/LoginPage.tsx:86-88` 删除「注册」链接 |
| 5 | thunk | `src/store/authSlice.ts` 删除 `registerUser`、`checkUsernameAvailability`、`RegisterPayload`、`createForumUser` fulfilled 副作用 |
| 6 | 依赖 | 删除 `import * as Backend from 'backend/src/Main'`（`:3`）与 `package.json` `backend` |
| 7 | i18n | `Register*` 文案保留无碍，但任何页面不得再引用（grep 断言 0 命中） |
| 8 | E2E | 删 `register.cjs` block 与所有注册场景（§8.4） |
| 9 | 测试 | 删 `forum-register-hint` 套件；新增「注册入口不存在」BDD（§8.1） |

### 3.5 `isAdminUser()`（DB role）首次怎么成立

- 新集合 `gm_forum_users` 为空 → 登录前的 `isAdminUser('admin')` 返回 `false`（`forumService.ts:220-227` 的 catch）。
- 首次成功登录时 **upsert** `admin` 的 `role='admin'` 记录（§3.3 第 3 步）→ 之后所有 `isAdminUser()` / `getAllAdminUsernames()` 成立。
- UI 层的 `isAdmin()`（`src/constants.ts:12`）仍用静态名单 `['admin']`，不依赖 DB；两者职责不同，保持现状。
- 影响面：登录前若直接构造发帖，管理员专属 UI（优先级、clearCommentsOnEdit）不出现——这是空库首启的预期形态，登录后恢复。

---

## 4. 品牌替换清单（file:line 级）

### 4.1 源码

| file:line | 现值 | 新值 |
|---|---|---|
| `src/i18n/index.ts:222` | `'巨大娘的玩耍'`（GiantessPlay zh） | `'游戏魔法'` |
| `src/i18n/index.ts:233` | `'巨大娘的玩耍 玩家社区，欢迎讨论游戏攻略、分享作品、反馈问题。'` | `'游戏魔法 玩家社区，欢迎讨论游戏攻略、分享作品、反馈问题。'` |
| `src/i18n/index.ts:510` | `'Giantess Play'` | `'GameMagic'` |
| `src/i18n/index.ts:521` | `'Giantess Play community — discuss game guides, share creations, and report issues.'` | `'GameMagic community — discuss game guides, share creations, and report issues.'` |
| `src/components/seo/JsonLd.tsx:15` | 注释内 `"巨大娘的玩耍 论坛"` | `"游戏魔法 论坛"` |
| `src/components/seo/PageHelmet.tsx:5` | 注释内 `巨大娘的玩耍 论坛` | `游戏魔法 论坛` |
| `src/components/seo/PageHelmet.tsx:40` | `siteNameZh='巨大娘的玩耍 论坛'` | `'游戏魔法 论坛'` |
| `src/components/seo/PageHelmet.tsx:41` | `siteNameEn='Giantess Play Forum'` | `'GameMagic Forum'` |
| `src/pages/HomePage.tsx:107` | `titleZh='巨大娘的玩耍 论坛 — 玩家社区'` | `'游戏魔法 论坛 — 玩家社区'` |
| `src/pages/HomePage.tsx:108` | `titleEn='Giantess Play Forum — Community'` | `'GameMagic Forum — Community'` |
| `src/pages/HomePage.tsx:110` | `descZh='巨大娘的玩耍 玩家社区，讨论游戏攻略、分享作品、反馈问题。'` | `'游戏魔法 玩家社区，讨论游戏攻略、分享作品、反馈问题。'` |
| `src/pages/HomePage.tsx:111` | `descEn` Giantess Play | `'GameMagic player community: discuss guides, share creations, report issues.'` |
| `src/pages/HomePage.tsx:113` | `siteNameZh='巨大娘的玩耍 论坛'` | `'游戏魔法 论坛'` |
| `src/pages/HomePage.tsx:114` | `siteNameEn='Giantess Play Forum'` | `'GameMagic Forum'` |
| `src/pages/PostDetailPage.tsx:416` | `siteNameZh='巨大娘的玩耍 论坛'` | `'游戏魔法 论坛'` |
| `src/pages/SearchPage.tsx:62` | 同上 | 同上 |
| `src/pages/TagPostsPage.tsx:37` | 同上 | 同上 |
| `src/pages/UserPage.tsx:57` | 同上 | 同上 |
| `src/constants.ts:19` | `paozigongsi` 显示名 | **整条删除** |
| `src/constants.ts:32` | `if (username==='paozigongsi') return '🌟'` | **删除** |

### 4.2 测试断言字面量（改）

| file:line | 处理 |
|---|---|
| `test/integration/forum-i18n-toggle/lang-toggle.test.tsx:159,188,207,227` | `'巨大娘的玩耍 论坛'` → `'游戏魔法 论坛'` |
| `test/integration/forum-seo/forum-seo-homepage.test.tsx:82,86,94,98,102,139` | 标题/描述/JSON-LD 名同步 §4.1 |
| `test/integration/forum-seo/forum-seo-jsonld.test.tsx:132` | 同上 |
| `test/integration/forum-seo/forum-seo-post-detail.test.tsx:134,150,166` | 同上 |
| `test/integration/forum-seo/forum-seo-tag-page.test.tsx:92,99,118,126` | 同上 |
| `test/integration/forum-seo/forum-seo-prerender.test.tsx:21,26,82,85` | 同上 |
| `test/integration/forum-search/forum-search.steps.ts:65` | 内容 `'巨大娘在城市中行走'` → `'游戏魔法在城市中运行'`（仅避免品牌残留） |
| `test/integration/forum-deploy-assets.feature:4` / steps | `gts-play.cn/forum/` → 本地 `publicPath` 断言（§7.1） |
| `test/features/forum-auth.feature` + steps | 删 GTS-Play 文案，改 admin-only 套件 |
| `test/features/forum-username-translation.*` | 删 `paozigongsi` 场景 |
| mailer/translate 相关测试 | 随功能不移植而删除 |

### 4.3 SEO / `<title>` 最终文案

| 页面 | `<title>` | meta description | og:site_name / JSON-LD name |
|---|---|---|---|
| 首页 | `游戏魔法 论坛 — 玩家社区`（en：`GameMagic Forum — Community`） | `游戏魔法 玩家社区，讨论游戏攻略、分享作品、反馈问题。` | `游戏魔法 论坛` / `GameMagic Forum` |
| 标签页 | `<tag> — 游戏魔法 论坛` | 同首页 | `游戏魔法 论坛` |
| 帖子详情 | `<标题> — 游戏魔法 论坛` | `游戏魔法 玩家社区...` | `游戏魔法 论坛` |
| 用户页 | 同标签页形态 | 同首页 | `游戏魔法 论坛` |

> 品牌判定口径：`巨大娘` / `Giantess` / `gts-play.cn` / `GTS-Play` 在 `src/` 与构建产物中命中数 = **0**（§8 specs ①）。

---

## 5. 外链与导航处理

### 5.1 `Header.tsx` 导航项逐条结论（D4）

| 项 | 现状 | 结论 |
|---|---|---|
| Logo（`<Link to="/">`） | `:123-125`，文案 `GiantessPlay + NavForum` | **保留**，文案改「游戏魔法 论坛」 |
| 「游戏」外链 `GAME_MAIN_URL` + 可达探测 | `:127`、`:85-117` | **删除**（GameMagic 站点地址待兄弟给；探测/开窗逻辑一并删） |
| 「加入QQ群」`QQ_GROUP_URL` | `:128-137` | **删除** |
| Discord | `:138-147` | **删除** |
| 「关于开发者」`DEVELOPER_URL` | `:148-155` | **删除** |
| 搜索框 / 语言切换 / 发帖 / 用户菜单 | 其余 | 保留 |
| 未登录时「注册」按钮 | `:238-240` | **删除**（§3.4） |

删除后 `Header` 的 `<nav class="header-nav">` 不再渲染任何 `<a>`；可整体移除该 `<nav>`（推荐）或留空容器（避免动 scss）。**推荐移除 `<nav>` 元素**，scss 不删（无引用不报错）。

### 5.2 `links.ts` 常量收敛

- 四个常量（`DEVELOPER_URL` / `QQ_GROUP_URL` / `GAME_MAIN_URL` / `GAME_DIRECT_URL`）全部指向 GTS，D4 要求「外链全部去掉，等地址再补」。
- 结论：**删除 `src/config/links.ts`**，删除 `Header.tsx:12` 的 import。未来补 GameMagic 地址时再新建该文件（新文件只放新站常量，不复用 GTS 值）。

### 5.3 `BASE_PATH` 与分享链接

- `BASE_PATH='/forum'`（`src/api/config.ts:50`）是 GTS 域名下的路径；GameMagic 暂无主域/托管路径（D5 只本地跑通）。
- 结论：`BASE_PATH = ''`（空串），分享链接用 `window.location.origin + window.location.pathname + '#/post/...'` 的现有拼接逻辑（`buildShareUrl`）自然得到本地地址；未来有站点地址时只改这一处。
- `webpack.config.js:17` 生产 `publicPath` 见 §7.1。

### 5.4 `public/index.html` 跳转脚本

- 现状：非主域一律 `replace` 到 `https://gts-play.cn/forum`（`:17-31`），带 `?stay=1` 例外。
- GameMagic 无主域 → **整段 `<script>` 删除**（保留 title 注释与基础样式）。不做 no-op 保留，避免未来误跳 GTS。
- dev-server（localhost:8094）本就两个分支都不匹配，删除后行为不变。

---

## 6. 云函数移植与命名

### 6.1 改名落点

| 维度 | 源 | 目标 |
|---|---|---|
| 目录 | `functions/forum-search/` | `cloudfunctions/gm-forum-search/` |
| 目录 | `cloudfunctions/forum-notifications/` | `cloudfunctions/gm-forum-notifications/` |
| `package.json.name` | `forum-search` / `forum-notifications` | `gm-forum-search` / `gm-forum-notifications` |
| 前端 `callFunction.name` | `forum-search`（`searchService.ts:35`） | `gm-forum-search` |
| 前端 `callFunction.name` | `forum-notifications`（`forumService.ts:1392/1393`、`:1522` 区） | `gm-forum-notifications` |
| 函数内集合 | `forum_posts`（`index.js:17`） | `gm_forum_posts`（+ `GM_FORUM_DB_ENV`） |
| 函数内集合 | `forum_notifications`（`index.js:20`） | `gm_forum_notifications`（+ `GM_FORUM_DB_ENV`） |
| `cloudbaserc.json` | 4 个函数 | 只留 2 个，`envVariables.GM_FORUM_DB_ENV='prod'` |

### 6.2 云函数集合解析（统一 helper）

两个函数内各放同一份（不跨函数 require，云函数独立部署）：

```
BASE = 'gm_forum_posts' | 'gm_forum_notifications'
env = process.env.GM_FORUM_DB_ENV || 'prod'
name = env === 'local' ? BASE + '_local' : BASE
```

### 6.3 本地未部署时的运行时行为（已知缺口，不偷加业务语义）

| 能力 | 前端现状 | 本地未部署表现 | 处理 |
|---|---|---|---|
| 搜索 | `searchService.searchPosts` 调 `gm-forum-search`，**无客户端兜底**，失败即 throw（`searchService.ts:39-41`） | SearchPage 进入错误/空态 | **保持**；列「已知缺口」。若要客户端关键词兜底 = 新待拍点（§10 D11） |
| 通知按帖已读 | `markAsReadByPost` 先调云函数，**catch 后回退逐条 `doc.update`**（`forumService.ts:1396-1409`） | 自动逐条更新，功能可用 | **保持既有 fallback**，不新增语义 |
| 通知全已读/清空 | `markAllRead` / `clearAll` 走云函数 | 云函数不可用 → 失败 | 列已知缺口；实现轮可复用逐条 fallback（属既有降级思路，不新增业务） |
| 邮件 | 已删 `adminNotifyMail` | 不发邮件 | D3 已知缺口 |
| 翻译 | `TRANSLATE_ENABLED=false` 短路 | 返回原文（单语） | D3 已知缺口 |

### 6.4 翻译短路（避免死请求）

`src/api/translateService.ts` 增加常量 `TRANSLATE_ENABLED = false`（或 webpack 注入 `__GM_TRANSLATE_ENABLED__`）；`translateText` 在 `source===target` 判断后、调用 `app.callFunction` 前，若禁用则直接 `return text`。这样发帖/编辑/评论不会因云函数缺失而每次超时/告警。

---

## 7. 构建与运行

### 7.1 webpack 生产 `publicPath`

- 现状：硬编码 `https://meta3d-...tcloudbaseapp.com/gts_play_pro/dist/forum/`（`webpack.config.js:17`）。
- GameMagic 无托管目录（D5）。结论：`publicPath: isDev ? '/' : 'auto'`（webpack 5 支持 `auto`，按运行时脚本地址推断；本地/未来任意子路径均可）。同时 `BASE_PATH=''`。
- `devServer.port` 保持 **8094**（与 GameMagic e2e 预览端口段 43200-43209 / 论坛 43210-43219 不冲突）。

### 7.2 `package.json`

- `name`：保持 `forum`（最小改动；GameMagic workspace 无同名包冲突）。
- 删 `"backend": "^0.0.1"`（`:21`）。
- 删 `"verify:entry"`（`:13`，GTS 线上入口门禁）。
- 补 `"copy-webpack-plugin"`（webpack 配置已 require，当前缺失）。
- 补 `"@gts/e2e-core": "link:../../../gts-e2e-core"`（devDependencies，防 `yarn install` 清掉 root symlink；§9）。
- scripts 保留：`dev` / `build` / `test` / `test:bdd`；新增 `e2e:forum`（薄封装，§8.3）。

### 7.3 `backend` 依赖移除

`backend` 只在 `src/store/authSlice.ts` 使用（`init` / `isLoginSuccess` / `checkPassword` / `registerUser` / `checkUserName`）。§3 改造后这些调用全部删除；`test/helpers/backendMock.ts` 与 jest `^backend/src/Main$` mapper 一并删除。**不新增任何替代 npm 包**（PBKDF2 用浏览器 Web Crypto）。

### 7.4 jest 两条跑道保活

| 跑道 | 配置 | 改造 |
|---|---|---|
| 裸 jest | `jest.config.ts` `testMatch:**/*.test.{ts,tsx}` | 删 `globalSetup/globalTeardown`（GTS 根脚本不存在）、删 backend mapper；`maxWorkers:2` 保留 |
| BDD cucumber | `jest.cucumber.json` `testMatch:**/*.steps.{ts,tsx}` | 同上；`maxWorkers:4` 保留 |
| SEO（冗余） | `jest.config.json` / `jest.seo.config.js` | 不移植（依赖 GTS 根 mutex；SEO 用例已在裸 jest 跑道） |

命令保持：`yarn test`、`yarn test:bdd`。新增测试只写 `.feature + .steps.tsx`（禁新增裸 `.test.tsx`，遵循 `test-standards.md` §12/T9）。

### 7.5 tsconfig 与 root 的 `typecheck`

- 论坛 `tsconfig.json` 独立（`include:["src","test"]`，`strict:false`）。
- GameMagic root `typecheck` 是**逐包显式列表**：`tsrs -p packages/gm-protocol/... && ... && packages/gm-ui/... && tsconfig.scripts.json`（`package.json:23`），**不含 `packages/forum`** → 论坛不参与 root typecheck，也不会被 root tsconfig 的 `exclude` 误伤。
- 结论：论坛自己用 `tsc --noEmit`（实现轮）验证；如需纳入统一门禁，单独立项加一行，不在本轮擅自改 root。
- root `jest.config.ts` 是**显式 projects 列表**（gm-protocol/gm-kernel/gm-daemon/gm-ui），不会自动扫到 `packages/forum` → 论坛测试必须走论坛自己的 `yarn test` / `yarn test:bdd`。

### 7.6 root `yarn build`

- root `build` = `build:ui && build:mods && build:templates`（`package.json:14`），**不包含论坛**。
- 结论：**不把论坛塞进 root build**（避免每次 GameMagic 构建都跑论坛 webpack）。论坛用 `yarn workspace forum build` 或进目录 `yarn build`。

---

## 8. 测试方案

### 8.1 BDD 落点（存量保留/删/改 + 新增）

**保留并改造**（品牌/集合断言同步）：
`forum-bug-status`、`forum-bug-status-expansion`、`forum-clear-comments-on-edit`、`forum-deleted-post-notifications`、`forum-discussion-status`、`forum-edit-contentlang`、`forum-header-search`、`forum-i18n-toggle`、`forum-last-editor`、`forum-like-toggle`、`forum-notification`、`forum-paste-image`、`forum-pinned-tabs`、`forum-post-read-status`、`forum-priority`、`forum-priority-sort`、`forum-reply-blockquote`、`forum-search`、`forum-seo/*`、`forum-share-copy-link`、`forum-share-instant-copy`、`forum-suggestion-in-progress`、`forum-all-exclude-patrol`。

**删除**：
`forum-discord-nav`、`forum-qq-group-nav`、`forum-game-login`、`forum-register-hint`、`forum-translate-tokenhub`、`test/unit/forum-admin-notify-email.*`、`test/unit/forum-mailer-bug-alert.*`、`test/features/forum-auth.*`（重写）、`forum-username-translation` 的 `paozigongsi` 场景。

**新增**（对应 §5 的 specs，命名与 feature 文件一致）：
- `test/features/forum-admin-login.feature` + steps（登录成功/错误口令/注册入口不存在）
- `test/integration/forum-brand/forum-brand.feature` + steps（渲染层品牌 0 残留）
- `test/integration/forum-collection-names/forum-collection-names.feature` + steps（`gm_forum_*` / `_local` / 熔断）
- `test/integration/forum-post-comment/forum-post-comment.feature` + steps（发帖→倒序→评论）
- `test/integration/forum-notification-read/forum-notification-read.feature` + steps（列表/已读）
- E2E：`test/e2e/scenarios/gm-forum-smoke.json`（§8.3）

> 新增套件只由 cucumber 跑道执行（T9 禁新增 `test/integration/**/*.test.tsx`）；交付报告必须写明「裸 jest 跑道不覆盖这些新 suite」。

### 8.2 Gherkin 纪律

- 中文场景、断言可证伪（具体值/文件名/数量/关键字 0 命中）。
- Given 只造环境、When 只动作、Then 才断言（`gherkin-phase-check`）。
- 禁源码文本断言（T3）：品牌 0 残留用**渲染后的 `document`/`textContent`** 或 E2E 页面文本，不读源码字符串。

### 8.3 e2e 接 `@gts/e2e-core` 的具体做法

**薄封装**（放 `packages/forum/test/e2e/`）：
- `e2e-runner.cjs`：`require('@gts/e2e-core/e2e-runner-lib.cjs')` → `runScenario({ packageName:'gm-forum', projectBlocksDir:./blocks, resolveUrl, runsDir:./__runs__, userDataPrefix:'pw-gmf-' })`。
- `run-regression.cjs`：`require.resolve('@gts/e2e-core/run-regression.cjs')`，注入 `--scenarios-dir ./scenarios`、`--runner ./e2e-runner.cjs`、`--cwd ../../..`（仓库根）、`--teardown-ports 43210-43219`。
- `e2e-helpers.cjs`：re-export `@gts/e2e-core/e2e-helpers.cjs`。
- `lib/e2e-runner-lib.cjs`、`lib/run-bundle.cjs`：re-export core（与 GameMagic 现有结构一致）。

**blocks 分层**：
- 通用（core 只有 5 个）：`browser`/`evaluate`/`screenshot`/`sleep`/`waitText` 直接用 core，不在论坛重复实现。
- 论坛专属放 `packages/forum/test/e2e/blocks/`：`setupApp`（注入 `auth/setUser` + `username:'admin'`）、`loginAdmin`（口令从 `process.env.GM_ADMIN_PASSWORD` 读，**不写死**）、`navigate`/`clickText`/`fillInput`/`selectAntdOption`/`uploadFile`（按需保留）。删 `register.cjs`。

**端口段**：论坛预览/回归用 **43210-43219**（GameMagic 用 43200-43209，避让）；dev-server 8094 不纳入 teardown 段。

**smoke 场景内容**（`scenarios/gm-forum-smoke.json`）：
1. `browser`（1 player, headless）
2. `goto`（论坛首页）
3. `waitText`：`游戏魔法`
4. `evaluate`：`document.title` 含 `游戏魔法`；`document.body.innerText` 中 `巨大娘` 出现次数 = 0、`gts-play.cn` 出现次数 = 0
5. `screenshot` + `saveLogs`

**必须删/改的存量场景**：
- 删：`scenarios/general/s2-bug-subproject.json`（断言已移除的 subProject 字段，已知陈旧）、`scenarios/diagnosis/*`（GTS 诊断）、`scenarios/manual/runid-smoke.json`、`diag-notification-bell-crash.json`、任何 login/register 场景。
- 改：`s1-markdown-linebreaks`、`s3-comments`、`s4-search`（搜索依赖云函数，未部署时该场景标 `known-gap` 或改断言错误态）、`s5-tag-filter`、`s6-toolbar-upload-image`：统一把 `forum_*` 断言改 `gm_forum_*`、URL 改论坛本地地址、登录改 `setupApp('admin')`。

### 8.4 判据

- 裸 jest：`Test Suites: N passed` / `Tests: M passed`（不是只看 exit code）。
- cucumber：同上，`npx jest -c jest.cucumber.json --no-cache`。
- e2e：日志 `Result: PASSED`（不是 exit code）。

---

## 9. 影响面表

| 本次新增/改动 | 触及的既有共享系统（file:line） | 该系统一条可跑断言 |
|---|---|---|
| 新增 `packages/forum` workspace 包 | `D:/Github/GameMagic/package.json:6`（workspaces `packages/*`） | `yarn workspaces info` 输出包含 `forum`（或 `require('forum/package.json').name==='forum'`） |
| 论坛构建独立 | `D:/Github/GameMagic/package.json:14`（root `build`） | root `build` 脚本仍只含 `build:ui && build:mods && build:templates`（不改） |
| 论坛测试独立 | `D:/Github/GameMagic/jest.config.ts:5-10`（显式 projects） | `npx jest --listTests` 结果不含 `packages/forum` |
| 论坛类型检查独立 | `D:/Github/GameMagic/package.json:23`（显式 tsrs 列表） | `yarn typecheck` 命令串 grep `packages/forum` = 0 命中 |
| 依赖解析 | `D:/Github/GameMagic/package.json:6` + yarn workspaces | `yarn install` 后 `node_modules/forum`（或 workspace 链接）存在；论坛 `node_modules` 能解析 `react`/`antd` |
| `@gts/e2e-core` symlink | `D:/Github/GameMagic/node_modules/@gts/e2e-core`（手工 symlink，未在 package.json 声明） | `yarn install` 后 `require.resolve('@gts/e2e-core/e2e-runner-lib.cjs')` 成功；失败即被 prune → 已在 `packages/forum/package.json` 用 `link:../../../gts-e2e-core` 兜住 |
| 共用 CloudBase env | `meta3d-local-9gacdhjl439cff76`（游戏 hosting 同 env） | `getCollectionName('forum_posts')` = `gm_forum_posts`（本地 `gm_forum_posts_local`），与 GTS `forum_posts` 零交集 |
| 新增云函数（未部署） | GTS 共享 env 已有 `forum-search`/`forum-notifications` 同名函数 | 新名 `gm-forum-search`/`gm-forum-notifications`，部署前 `app.callFunction` 对旧名 0 调用（grep 前端 callFunction 名 = 新名） |
| 品牌/SEO 改动 | 无共享系统（仅论坛包内） | 构建产物 / 渲染页 `巨大娘`、`gts-play.cn` 出现次数 = 0 |
| root `yarn test`（若有人跑） | `jest.config.ts` 显式 projects | 论坛不进入 root 测试；论坛单独 `cd packages/forum && yarn test` |

---

## 10. 待拍点（D10 起，只留真分叉）

| 编号 | 问题 | 选项 | 推荐 | 是否行为变更 |
|---|---|---|---|---|
| D10 | admin 记录首次创建方式 | (a) 首次成功登录时 upsert `role:'admin'`；(b) 手动 seed 脚本预置 | **(a)**：无部署也能本地自洽 | 是（空库首启后自动产生 1 条用户记录） |
| D11 | 搜索云函数未部署时的前端表现 | (a) 保持 throw（错误/空态）；(b) 增加客户端关键词过滤兜底 | **(a)**：不偷加业务语义；要兜底单独立项 | 是（(b) 会改变搜索命中范围） |
| D12 | 删除全部外链后 Header 导航 | (a) 移除整个 `<nav>`（仅留 Logo）；(b) 保留占位禁用项（如「游戏(即将上线)」） | **(a)**：最小面、无死链 | 是（导航项数量变化） |
| D13 | 生产 `publicPath` / `BASE_PATH` | (a) `publicPath:'auto'` + `BASE_PATH:''`；(b) 预留固定子路径如 `/gm-forum/` | **(a)**：本地/未来托管皆可，无需先定域名 | 是（影响分享链接与静态资源地址） |
| D14 | 邮件 / 翻译后续接入时机 | (a) 本轮完全不接（D3）；(b) 本轮顺手接 translate（需 TokenHub 凭据） | **(a)**：凭据与成本不在本轮；`TRANSLATE_ENABLED=false` 短路 | 是（(b) 会恢复双语翻译） |

> 已直接定掉、不占位的实现细节：云函数环境变量名 `GM_FORUM_DB_ENV`；e2e 端口段 43210-43219；PBKDF2 迭代 210000；图片存储前缀 `gm-forum-images/`；localStorage key `gm_forum_*`。

---

## 11. 风险与已知缺口

1. **身份可伪造**：登录态是前端 Redux + localforage，devtools 可 `dispatch({type:'auth/setUser',payload:{username:'admin'}})` 伪造。真正的写权限边界是 CloudBase 集合安全规则（本任务不改）。→ 必须写进交付报告。
2. **admin 口令哈希随包分发**：盐+PBKDF2 哈希在 bundle 中，可离线爆破；仅单管理员、强口令 + 高迭代时是「UI 门禁」而非鉴权。→ D7 残留风险。
3. **搜索依赖云函数**：本地未部署 `gm-forum-search` → 搜索 throw（无客户端兜底）。→ 已知缺口；要兜底走 D11。
4. **通知「全已读/清空」依赖云函数**：未部署时失败；`markAsReadByPost` 有逐条 fallback。→ 已知缺口。
5. **邮件未移植**：`adminNotifyMail` 删除，管理员不再收到邮件通知。→ D3。
6. **翻译未移植**：`TRANSLATE_ENABLED=false`，全站单语发布。→ D3/D14。
7. **品牌外链待地址**：GameMagic 站点/开发者/社区地址未给，Header 外链已全删。→ 待兄弟补地址后新建 `links.ts`。
8. **新空集合导致 `isAdminUser()` 首启为假**：登录前管理员专属 UI 不出现；首次登录 upsert 后恢复。→ §3.5。
9. **`@gts/e2e-core` symlink 易被 `yarn install` 清理**：未在任何 `package.json` 声明。→ 用 `link:` 依赖兜住（§7.2/§9）。
10. **`copy-webpack-plugin` 缺失依赖**：源仓靠 GTS root 提升；GameMagic 独立安装会 build 失败。→ 已列入 §7.2。
11. **jest globalSetup 路径依赖 GTS 根**：不删会导致 GameMagic 下 jest 启动即找不到模块。→ §7.4 删除。
12. **GTS 存量 E2E 场景写死 `forum_*` 与 GTS URL**：直接照搬会全红。→ §8.3 逐条改/删。
13. **CloudBase 集合需先存在**：9 个 `gm_forum_*`（及 `_local`）未创建时，首次写入可能失败。→ §2.6 建集合步骤（实现轮/运维执行，本轮不写线上）。
14. **`s2-bug-subproject` 陈旧**：不移植（断言已移除字段）。
15. **`forum_search_index` / `forum_subscriptions` 可能无实际用途**：搜索走云函数全量缓存，subscriptions 需核对引用；建议保留空集合以免代码引用报错（实现轮 grep 确认）。

---

## 12. 实现轮预期与最大不确定点（给调度方）

- 预期轮次：**3～4 轮**（① 骨架复制 + 配置/依赖/集合改造；② 账号登录 + 品牌/外链 + 云函数改名；③ 测试改造 + e2e core 接入 + 本地跑通；④ 修复回归）。
- 最大不确定点：
  1. `@gts/e2e-core` 在 GameMagic 工作区的解析/端口/预览服务启动方式（论坛是静态 webpack-dev-server，core 的 preview 机制需确认能否直接指向 8094）。
  2. `forum-search` 云函数源码依赖 `search-core.js` 生成链（`scripts/sync-search-core.mjs` 是否在 GameMagic 存在），可能需要手工搬运生成物。
  3. CloudBase `gm_forum_*_local` 集合是否已存在 / 匿名写权限是否放行（决定本地联调能否真写）。
  4. PBKDF2 210000 迭代在低配机登录耗时是否可接受。
