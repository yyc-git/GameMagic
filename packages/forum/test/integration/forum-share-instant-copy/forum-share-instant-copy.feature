# language: zh-CN
功能: 论坛分享按钮点击即自动复制并提示
  点一次分享按钮即自动复制完整分享链接并提示，同时保留分享弹窗与 share_post 通知

  场景: 登录用户点击一次分享按钮即复制完整 URL 并提示
    假设 帖子 "post-share-01" 存在且作者是 "postauthor"
    而且 用户 "testuser" 已登录
    当 用户访问帖子详情页 "post-share-01"
    而且 点击分享按钮
    那么 剪贴板应收到 buildShareUrl 产出的分享链接
    而且 应出现「链接已复制」提示
    而且 分享弹窗应仍然显示

  场景: 剪贴板写入失败时提示失败且不关闭弹窗
    假设 帖子 "post-share-01" 存在且作者是 "postauthor"
    而且 用户 "testuser" 已登录
    而且 剪贴板写入会失败
    当 用户访问帖子详情页 "post-share-01"
    而且 点击分享按钮
    那么 应出现「复制失败，请手动选中链接复制」提示
    那么 应调用 createNotification 且通知类型为 "share_post"
    而且 分享弹窗应仍然显示

  场景: 点击分享仍然发送 share_post 通知
    假设 帖子 "post-share-01" 存在且作者是 "postauthor"
    而且 用户 "testuser" 已登录
    当 用户访问帖子详情页 "post-share-01"
    而且 点击分享按钮
    那么 应调用 createNotification 且通知类型为 "share_post"
    而且 通知目标用户应为 "postauthor"
    而且 通知来源用户应为 "testuser"
