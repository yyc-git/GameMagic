# 有问题啊

- 
> 七、M 阶段验收清单
前置（当前未登录，实测报「无有效身份信息」）：
node "%APPDATA%\npm\node_modules\@cloudbase\cli\bin\tcb" login
cd D:\Github\GameMagic && yarn build:ui && yarn start
打开 127.0.0.1
建项目：需求里故意带 <script>alert(1)</script> → 应显示为纯文本、不弹窗
点「运行」→ iframe 看到需求原文
点「撤销上一步」→ 项目从列表消失
建正常项目 → 点「部署」→ 拿到 URL 能打开
临时挪走 hermes → 刷新，/api/health 报 available:false 且不崩

测试文件怎么是.test.ts，怎么不是bdd啊？
怎么没有引入e2e测试？

- 
> 点「撤销上一步」→ 项目从列表消失

没有重做吗？

- 运行后，显示有问题：
GameMagic 项目
需求原文：
{{REQUIREMENT}}

需求原文明明是：测试一下


- 部署失败

CloudBase CLI 2.11.6
Try the tcb ai command to start your AI full-stack development experience
unhandledRejection CloudBaseError: No valid identity information, please use cloudbase login to login
    at HostingDeploy.<anonymous> (C:\Users\one\AppData\Roaming\npm\node_modules\@cloudbase\cli\dist\standalone\cli.js:280648:27)
    at Generator.next (<anonymous>)
    at fulfilled (C:\Users\one\AppData\Roaming\npm\node_modules\@cloudbase\cli\dist\standalone\cli.js:280497:58)
    at process.processTicksAndRejections (node:internal/process/task_queues:104:5) {
  original: null,
  code: '',
  requestId: '',
  action: '',
  meta: {}
}
× No valid identity information, please use cloudbase login to login
CloudBase 部署失败，已回退到本地静态 URL；请先确认已登录 tcb（tcb login）。tcb 入口: C:\Users\one\AppData\Roaming\npm\node_modules\@cloudbase\cli\bin\tcb
本地回退: file:///D:/Github/GameMagic-projects/project-1796693817248/index.html
项目列表

# 有疑问

- 怎么没有让用户接入自己的hermes啊?

- 说清楚当前是如何实现的？用户操作的流程是什么，每一步都做了什么，每一步如何实现的？事件朔源、模组是如何实现的？方案是如何落实的？
依次把这些问题都要说清楚！




另外：
ui也要bdd测试，可以用jest快照来测试；

> 运行	按钮→iframe	POST /api/projects/:id/run	起 node server.cjs（项目目录），端口 43200 起递增，返回 http://127.0.0.1:43xxx/
> 部署	按钮	POST /api/projects/:id/deploy	tcb hosting deploy <项目> /games/<id>/ -e <envId>，失败回退 file:// 本地 URL

要知道这是在浏览器啊，怎么能用node, tcb命令？

> 整个过程中 hermes 一次都没参与 —— 这就是你问的"怎么没让用户接入 hermes"的答案：V0.1 里根本没有 AI 参与开发，全是文件操作。

这个不对啊，要用用户的本地hermes啊！这个是核心流程要跑通啊


- 模组怎么没用游戏中模组的架构啊？而且怎么都是nodejs？这个平台是运行在浏览器中的！








方案还需要搞清楚：
- 用户在开发游戏的功能时，如何保证不出bug？

我们现在开发游戏功能时，是通过走feat流程。该流程通过审核、测试、M阶段自测这几个环节来保证没有bug的。那么用户那边该怎么保证？如何尽量复用我们这边的沉淀（如审核、测试体系和机制等）？


- 如何把平台这边的功能模块（如基于tripo建模型）复用到用户的游戏中？





> 一句话总结：我测的是“每个零件单独能用”，没测“零件装起来能不能用”“用时多快”“失败后留下什么”。 

是不是没写bdd集成测试来测试真实链路？不是应该有 bdd单元测试和bdd集成测试吗？是没走feat或者fix流程吗？


> 5	点「让 hermes 改进」输入「把背景改成深空星空」	flow-ai-edit 建副本 → 启动真实 hermes（hermes.exe -z "把背景改成深空星空" --in <副本>）
6	—	hermes 真的动手改代码了：它读取副本里的 index.html、src/server.ts，然后重写成一个完整的「深空战机」——带 canvas 星空背景、HUD、玩家飞船、左右移动射击


"让 hermes 改进"是怎么实现的？它为什么会重写成游戏代码了？这符合方案的设计吗？



v0.2c
# 完善 平台模组:
- 参考mods/改造
  - 分成多个种类的模组(如新建项目、运行等种类)，实现对应的协议（prototype）
  - 需要参数化啊，参考unit mod，方便以后可开发编辑器来构造
  - 平台内核需要调度平台模组（只知道模组种类，不知道具体的模组）

- 流程模组改进：flow-ai-edit、flow-new-game、flow-run-game实现完整步骤（如笼子七道、审核、e2e等）（注意：每个flow的步骤可能不一样，如可能没有e2e）
flow-deploy可以暂时删除

- 模板应该要移入flow-new-game，作为其内部文件



# 修改bug
  - 增加了一段文字->撤销：整个项目被删除了;然后再次创建项目->运行，显示为：{{PROJECT_NAME}}
{{REQUIREMENT}}



# 游戏模组（游戏代码中使用的模组）:
- 参考mods/改造
  - 分成多个种类的模组，实现对应的协议（prototype）
  - 需要参数化啊，参考unit mod，方便以后可开发编辑器来构造




v0.3

游戏模组（游戏代码中使用的模组）:
<!-- - 参考mods/改造
  - 分成多个种类的模组，实现对应的协议（prototype）
  - 需要参数化啊，参考unit mod，方便以后可开发编辑器来构造 -->

- 新增模组
  - 页面模组(e.g. Page API, json)
  - 页面管理模组(manage 页面模组)



- 新增游戏内核（核心逻辑）（游戏代码=游戏内核+游戏模组）
  - 游戏内核需要调度游戏模组（只知道模组种类，不知道具体的模组）
  - 实现Loop（init，loop=update+render，参考Loop.ts）



v0.4

- 具备最基本的玩法:
能进入关卡
显示地图
显示玩家（一个方块）
玩家可以左右移动
第三人称相机

- 允许更改功能：
将玩家模型改为球

- 使用多人联网的架构来写代码（渲染、逻辑分离，事件驱动，状态同步）
但是暂时只支持单人游戏，服务器直接在本地，不需要网络框架（因为是单人，无需网络同步等网络层逻辑）



v0.5

- 开放给第一批用户测试:
要能下载exe文件
能接入本地hermes（自带）
仅需用户提供api key（deepseek）



要增加新的需求：
平台的安装包需要自带hermes。这样的好处是：
用户无需有本地hermes，只要提供api key（deepseek）即可；
如果用户有本地hermes，则可以互相隔离，杜绝记忆等互相影响；




为什么测试文件没有对应的feature？e.g.  rpc.steps.ts

架构有问题啊：
平台模组的协议怎么都放在一个项目了（gm-protocol），应该把不同种类的协议放到不同的项目中;
为什么平台模组还是有index.ts?
为什么有flow-ai-edit/？

游戏模组（游戏代码中使用的模组）也要一样改造:
- 参考mods/改造
  - 分成多个种类的模组，实现对应的协议（prototype）
  - 需要参数化啊，参考unit mod，方便以后可开发编辑器来构造














v0.4

- 具备最基本的玩法:
能进入关卡
显示地图
显示玩家（一个方块）
玩家可以左右移动
第三人称相机

- 允许更改功能：
将玩家模型改为球

- 使用多人联网的架构来写代码（渲染、逻辑分离，事件驱动，状态同步）
但是暂时只支持单人游戏，服务器直接在本地，不需要网络框架（因为是单人，无需网络同步等网络层逻辑）



v0.5

- 开放给第一批用户测试:
要能下载exe文件
能接入本地hermes（自带）
仅需用户提供api key（deepseek）



- 要增加新的需求：
平台的安装包需要自带hermes。这样的好处是：
用户无需有本地hermes，只要提供api key（deepseek）即可；
如果用户有本地hermes，则可以互相隔离，杜绝记忆等互相影响；


- 平台可以热更新
刷新浏览器就可以拿到最新的平台模组、游戏模组
