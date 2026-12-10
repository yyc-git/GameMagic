Feature: 论坛用户名自动翻译

	Scenario: 管理员用户显示双语名称
		Given 当前语言为 zh
		When 显示 admin 用户
		Then 显示为 "开发团队"
		Given 当前语言为 en
		When 显示 admin 用户
		Then 显示为 "Dev Team"

	Scenario: 用户注册时自动创建 forum_user 记录
		Given 用户注册 username = "TestPlayer"
		When 注册成功
		Then forum_user 集合中存在 username 为 "TestPlayer" 的文档
		And translatedName 字段包含 zh 翻译
		And translatedName 字段包含 en 翻译

	Scenario: 注册时自动翻译用户名
		Given 用户注册 username = "小明"
		When 注册成功并创建 forum_user
		Then forum_user.translatedName.zh 为 "小明"
		And forum_user.translatedName.en 为 "Xiao Ming"（假定翻译结果）

	Scenario: 翻译失败不阻塞用户注册
		Given 翻译服务不可用
		When 用户注册 username = "TestPlayer"
		Then 注册仍成功
		And forum_user.translatedName 为 undefined

	Scenario: 帖子列表中用户名显示翻译版本
		Given 当前语言为 en
		And post.authorName = "小明"
		And forum_user("小明").translatedName.en = "Xiao Ming"
		When 显示帖子列表
		Then PostCard 作者名显示为 "Xiao Ming"

	Scenario: 帖子详情页作者名显示翻译版本
		Given 当前语言为 en
		And post.authorName = "小明"
		And forum_user("小明").translatedName.en = "Xiao Ming"
		When 显示帖子详情
		Then 作者名显示为 "Xiao Ming"

	Scenario: 评论作者名显示翻译版本
		Given 当前语言为 en
		And comment.authorName = "小红"
		And forum_user("小红").translatedName.en = "Little Red"
		When 显示评论
		Then 评论作者名显示为 "Little Red"

	Scenario: 通知中用户名显示翻译版本
		Given 当前语言为 en
		And notification.sourceUsername = "小明"
		And forum_user("小明").translatedName.en = "Xiao Ming"
		When 显示通知
		Then sourceUsername 显示为 "Xiao Ming"

	Scenario: 用户页面显示翻译后的用户名
		Given 当前语言为 en
		And userId = "小明"
		And forum_user("小明").translatedName.en = "Xiao Ming"
		When 显示用户页面
		Then displayName 显示为 "Xiao Ming"

	Scenario: 缓存命中不回源
		Given translatedNameCache 已缓存 "小明" 的中英文翻译
		When 获取 "小明" 的翻译
		Then 不调用 getForumUser API
		And 返回缓存的翻译版本

	Scenario: 回退到原生用户名
		Given 当前语言为 en
		And forum_user("EnglishName").translatedName 不存在
		When 显示 "EnglishName"
		Then 显示为 "EnglishName"

	Scenario: 并发请求去重
		Given forum_user("小明").translatedName.en = "Xiao Ming"
		When 两个组件同时获取 "小明" 的翻译
		Then getForumUser 只被调用一次
		And 两个请求都返回 "Xiao Ming"
