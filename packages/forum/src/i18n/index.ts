import { ForumLanguageKey } from './enums';
import { ForumLanguage } from './language';

export type ForumI18nData = Record<string, string>;

const TAG_NAME_ZH_TO_EN: Record<string, string> = {
    '公告': 'Announcements',
    '讨论': 'Discussion',
    '攻略': 'Guides',
    '展示': 'Showcase',
    '建议': 'Suggestion',
    'Bug': 'Bug',
    '问答': 'Q&A',
    '求助': 'Help',
    '资源': 'Resources',
};

export function translateTagName(tagName: string, language: ForumLanguage): string {
    if (language === 'en') {
        return TAG_NAME_ZH_TO_EN[tagName] || tagName;
    }
    return tagName;
}

const TAG_DESC_ZH_TO_EN: Record<string, string> = {
    '游戏攻略分享': 'Game guide sharing',
    '作品展示': 'Showcase of fan works',
    '游戏讨论': 'Game discussions',
    '社区反馈': 'Community feedback',
    'Bug 反馈': 'Bug reports',
    '问答讨论': 'Q&A discussions',
};

export function translateTagDescription(desc: string, lang: ForumLanguage): string {
    if (lang === 'en') {
        return TAG_DESC_ZH_TO_EN[desc] || desc;
    }
    return desc;
}

export function getForumTextData(): Record<'zh' | 'en', ForumI18nData> {
    return {
        zh: {
            // 首页
            [ForumLanguageKey.TabLatest]: '最新',
            [ForumLanguageKey.TabHot]: '热帖',
            [ForumLanguageKey.TabBest]: '好评',
            [ForumLanguageKey.TabEssence]: '精华',
            [ForumLanguageKey.TabPriority]: '优先级',
            [ForumLanguageKey.NoPosts]: '暂无帖子',

            // 标签
            [ForumLanguageKey.TagAnnouncement]: '公告',
            [ForumLanguageKey.TagDiscussion]: '讨论',
            [ForumLanguageKey.TagStrategy]: '攻略',
            [ForumLanguageKey.TagShowcase]: '展示',
            [ForumLanguageKey.TagBug]: 'Bug',
            [ForumLanguageKey.TagQA]: '问答',
            [ForumLanguageKey.TagSuggestion]: '建议',
            [ForumLanguageKey.TagHelp]: '求助',
            [ForumLanguageKey.TagResource]: '资源',

            // 帖子
            [ForumLanguageKey.CreatePost]: '发帖',
            [ForumLanguageKey.EditPost]: '编辑',
            [ForumLanguageKey.DeletePost]: '删除',
            [ForumLanguageKey.Reply]: '回复',
            [ForumLanguageKey.CancelReply]: '取消回复',
            [ForumLanguageKey.Submit]: '提交',

            // 评论
            [ForumLanguageKey.AddComment]: '发表评论',
            [ForumLanguageKey.ReplyTo]: '回复 @',
            [ForumLanguageKey.ReplyToWithContent]: '回复 @{0}：',
            [ForumLanguageKey.Cancel]: '取消',
            [ForumLanguageKey.Delete]: '删除',
            [ForumLanguageKey.NoComments]: '暂无评论',

            // 编辑器
            [ForumLanguageKey.WriteMarkdown]: 'Markdown',
            [ForumLanguageKey.WriteRichText]: '富文本',
            [ForumLanguageKey.EditorTitle]: '标题',
            [ForumLanguageKey.EditorContent]: '内容',
            [ForumLanguageKey.EditorPreview]: '预览',
            [ForumLanguageKey.EditorImage]: '图片',
            [ForumLanguageKey.EditorLink]: '链接',
            [ForumLanguageKey.EditorEmoji]: '表情',
            [ForumLanguageKey.EditorBold]: '加粗',
            [ForumLanguageKey.EditorStrike]: '删除线',
            [ForumLanguageKey.EditorColor]: '字体颜色',
            [ForumLanguageKey.SearchPlaceholder]: '搜索帖子...',

            // 状态标签
            [ForumLanguageKey.BugOpen]: '进行中',
            [ForumLanguageKey.BugClosed]: '已关闭',
            [ForumLanguageKey.QAOpen]: '未解决',
            [ForumLanguageKey.QAResolved]: '已解决',
            [ForumLanguageKey.SuggestionAdopted]: '已采纳',
            [ForumLanguageKey.SuggestionNotAdopted]: '待审核',
            [ForumLanguageKey.SuggestionRejected]: '已拒绝',
            [ForumLanguageKey.SuggestionInProgress]: '进行中',
            [ForumLanguageKey.HelpSolved]: '已解决',
            [ForumLanguageKey.HelpUnsolved]: '未解决',
            [ForumLanguageKey.DiscussionOpen]: '开放中',
            [ForumLanguageKey.DiscussionClosed]: '已关闭',
            [ForumLanguageKey.PostPinned]: '置顶',
            [ForumLanguageKey.PostEssence]: '精华',

            // 标签筛选
            [ForumLanguageKey.TagAll]: '全部',
            [ForumLanguageKey.TagBugAll]: '全部',
            [ForumLanguageKey.TagBugOpen]: '进行中',
            [ForumLanguageKey.TagBugClosed]: '已关闭',
            [ForumLanguageKey.TagQAAll]: '全部',
            [ForumLanguageKey.TagQAOpen]: '未解决',
            [ForumLanguageKey.TagQAResolved]: '已解决',
            [ForumLanguageKey.TagSuggestionAll]: '全部',
            [ForumLanguageKey.TagSuggestionAdopted]: '已采纳',
            [ForumLanguageKey.TagSuggestionNotAdopted]: '待审核',
            [ForumLanguageKey.TagSuggestionRejected]: '已拒绝',
            [ForumLanguageKey.TagSuggestionInProgress]: '进行中',
            [ForumLanguageKey.TagHelpAll]: '全部',
            [ForumLanguageKey.TagHelpSolved]: '已解决',
            [ForumLanguageKey.TagHelpUnsolved]: '未解决',
            [ForumLanguageKey.TagDiscussionAll]: '全部',
            [ForumLanguageKey.TagDiscussionOpen]: '开放中',
            [ForumLanguageKey.TagDiscussionClosed]: '已关闭',

            // 分页
            [ForumLanguageKey.Total]: '共 {0} 条',
            [ForumLanguageKey.Page]: '第 {0} 页',

            // 用户
            [ForumLanguageKey.Login]: '登录',
            [ForumLanguageKey.Username]: '用户名',
            [ForumLanguageKey.Password]: '密码',
            [ForumLanguageKey.ConfirmPassword]: '再输一遍密码',
            [ForumLanguageKey.Register]: '注册',
            [ForumLanguageKey.Logout]: '退出登录',
            [ForumLanguageKey.Welcome]: '欢迎',
            [ForumLanguageKey.UserInfo]: '个人中心',

            // 消息
            [ForumLanguageKey.Loading]: '加载中...',
            [ForumLanguageKey.FailedToLoad]: '加载失败',
            [ForumLanguageKey.PostDeletedOrNotAvailable]: '该帖可能已被删除',
            [ForumLanguageKey.FailedToCreate]: '创建失败',
            [ForumLanguageKey.FailedToDelete]: '删除失败',
            [ForumLanguageKey.SuccessCreated]: '创建成功',
            [ForumLanguageKey.SuccessDeleted]: '删除成功',
            [ForumLanguageKey.ConfirmDeletePost]: '确认删除此帖子？',
            [ForumLanguageKey.ConfirmDeleteComment]: '确认删除此评论？',
            [ForumLanguageKey.LoginRequired]: '请先登录',

            // 注册校验
            [ForumLanguageKey.UsernameRequired]: '请输入用户名',
            [ForumLanguageKey.UsernameTooShort]: '用户名至少 2 个字符',
            [ForumLanguageKey.PasswordMismatch]: '两次输入的密码不一致',

            // 帖子信息
            [ForumLanguageKey.Author]: '作者',
            [ForumLanguageKey.Views]: '浏览',
            [ForumLanguageKey.Comments]: '评论',
            [ForumLanguageKey.Likes]: '点赞',
            [ForumLanguageKey.ContentPreviewEmpty]: '暂无内容',

            // 搜索
            [ForumLanguageKey.SearchTitle]: '搜索',
            [ForumLanguageKey.SearchNoResults]: '未找到相关内容',
            [ForumLanguageKey.SearchResults]: '搜索结果',
            [ForumLanguageKey.SearchResultCount]: '找到 {0} 条结果',

            // 通用
            [ForumLanguageKey.Confirm]: '确定',
            [ForumLanguageKey.OK]: '确定',
            [ForumLanguageKey.Back]: '返回',
            [ForumLanguageKey.Save]: '保存',
            [ForumLanguageKey.Close]: '关闭',

            [ForumLanguageKey.Unknown]: '未知',
            [ForumLanguageKey.Uncategorized]: '未分类',
            [ForumLanguageKey.LoadingFailed]: '加载失败，请稍后重试',
            [ForumLanguageKey.ViewCount]: '浏览 {0}',
            [ForumLanguageKey.LikeCount]: '点赞 {0}',
            [ForumLanguageKey.CommentCount]: '评论 {0}',
            [ForumLanguageKey.ReplyComment]: '回复 ',
            [ForumLanguageKey.Pinned]: '置顶',
            [ForumLanguageKey.Essence]: '精华',
            [ForumLanguageKey.BugReport]: 'Bug 待修复',
            [ForumLanguageKey.BugFixed]: 'Bug 已修复',

            [ForumLanguageKey.FilterAll]: '全部',
            [ForumLanguageKey.Open]: '进行中',
            [ForumLanguageKey.Closed]: '已关闭',
            [ForumLanguageKey.Unresolved]: '未解决',
            [ForumLanguageKey.Resolved]: '已解决',

            [ForumLanguageKey.BugStatusTitle]: 'Bug 状态',
            [ForumLanguageKey.BugOpenLabel]: '进行中',
            [ForumLanguageKey.BugClosedLabel]: '已关闭',

            [ForumLanguageKey.QAStatusTitle]: '问题状态',
            [ForumLanguageKey.QAOpenLabel]: '未解决',
            [ForumLanguageKey.QAResolvedLabel]: '已解决',

            [ForumLanguageKey.SuggestionStatusTitle]: '建议状态',
            [ForumLanguageKey.SuggestionAdoptedLabel]: '已采纳',
            [ForumLanguageKey.SuggestionNotAdoptedLabel]: '待审核',
            [ForumLanguageKey.SuggestionRejectedLabel]: '已拒绝',
            [ForumLanguageKey.SuggestionInProgressLabel]: '进行中',

            [ForumLanguageKey.AdminDisplayName]: '开发团队',

            [ForumLanguageKey.HelpStatusTitle]: '求助状态',
            [ForumLanguageKey.HelpSolvedLabel]: '已解决',
            [ForumLanguageKey.HelpUnsolvedLabel]: '未解决',

            [ForumLanguageKey.CommentReplyLabel]: '回复 ',
            [ForumLanguageKey.CancelReplyComment]: '取消',

            // 导航
            [ForumLanguageKey.BrandName]: '游戏魔法',
            [ForumLanguageKey.NavForum]: '论坛',
            [ForumLanguageKey.NavGame]: '游戏',
            [ForumLanguageKey.NavQQGroup]: '加入QQ群',
            [ForumLanguageKey.NavAboutDeveloper]: '关于开发者',
            [ForumLanguageKey.NavTags]: '分区',
            [ForumLanguageKey.NavInfo]: '信息',

            // 侧边栏
            [ForumLanguageKey.SidebarTags]: '分区',
            [ForumLanguageKey.SidebarInfo]: '信息',
            [ForumLanguageKey.SidebarDescription]: '游戏魔法 玩家社区，欢迎讨论游戏攻略、分享作品、反馈问题。',
            [ForumLanguageKey.SidebarRule]: '请遵守社区规范，友善交流。',

            // 时间
            [ForumLanguageKey.LoadMore]: '加载更多',
            [ForumLanguageKey.PostCount]: '帖子数',
            [ForumLanguageKey.MomentAgo]: '刚刚',
            [ForumLanguageKey.MomentMinute]: '{0} 分钟前',
            [ForumLanguageKey.MomentHour]: '{0} 小时前',
            [ForumLanguageKey.MomentDay]: '{0} 天前',
            [ForumLanguageKey.MomentMonth]: '{0} 个月前',

            // 时间
            [ForumLanguageKey.PostedAt]: '发布于',
            [ForumLanguageKey.EditedAt]: '编辑于',

            // 分享
            [ForumLanguageKey.Share]: '分享',
            [ForumLanguageKey.CopyLink]: '复制链接',
            [ForumLanguageKey.LinkCopied]: '链接已复制',
            [ForumLanguageKey.ShareCopyFailed]: '复制失败，请手动选中链接复制',

            // 登录提示
            [ForumLanguageKey.LoginHint]: '用户名和密码跟游戏中的用户名和密码一样',

            // 通知
            [ForumLanguageKey.NotificationTitle]: '通知',
            [ForumLanguageKey.NotificationTabAll]: '全部',
            [ForumLanguageKey.NotificationTabUnread]: '未读',
            [ForumLanguageKey.NotificationEmpty]: '暂无通知',
            [ForumLanguageKey.NotificationNoUnread]: '没有未读通知',
            [ForumLanguageKey.NotificationMarkAsRead]: '标为已读',
            [ForumLanguageKey.NotificationMarkAllRead]: '全部标为已读',
            [ForumLanguageKey.NotificationType_comment_post]: '{0} 评论了你的帖子',
            [ForumLanguageKey.NotificationType_reply_comment]: '{0} 回复了你的评论',
            [ForumLanguageKey.NotificationType_like_post]: '{0} 赞了你的帖子',
            [ForumLanguageKey.NotificationType_share_post]: '{0} 分享了你的帖子',
            [ForumLanguageKey.NotificationType_new_post]: '{0} 发布了新帖',
            [ForumLanguageKey.NotificationType_new_comment]: '{0} 发布了新评论',
            [ForumLanguageKey.NotificationType_edit_post]: '{0} 编辑了你的帖子',
            [ForumLanguageKey.NotificationType_delete_post]: '{0} 删除了你的帖子',
            [ForumLanguageKey.NotificationType_delete_comment]: '{0} 删除了你的评论',
            [ForumLanguageKey.NotificationType_admin_edit_post]: '{0} 编辑了一篇帖子',
            [ForumLanguageKey.NotificationType_admin_delete_post]: '{0} 删除了一篇帖子',
            [ForumLanguageKey.NotificationClearAll]: '清空',
            [ForumLanguageKey.NotificationClearAllConfirm]: '确定要清空所有通知吗？',

            // 优先级
            [ForumLanguageKey.PriorityLow]: '优先级低',
            [ForumLanguageKey.PriorityMedium]: '优先级中',
            [ForumLanguageKey.PriorityHigh]: '优先级高',
            [ForumLanguageKey.PriorityLabel]: '优先级',

            // 操作失败
            [ForumLanguageKey.FailedToUpdate]: '操作失败',

            // 订阅
            [ForumLanguageKey.Subscribe]: '订阅',
            [ForumLanguageKey.Subscribed]: '已订阅',
            [ForumLanguageKey.SubscribeConfirm]: '订阅后，当该帖子有新评论、被编辑或删除时，你将收到通知。是否继续？',
            [ForumLanguageKey.SuccessSubscribed]: '订阅成功',
            [ForumLanguageKey.SuccessUnsubscribed]: '已取消订阅',

            // 订阅通知类型
            [ForumLanguageKey.NotificationType_post_subscribed_comment]: '{0} 评论了你订阅的帖子',
            [ForumLanguageKey.NotificationType_post_subscribed_edit]: '{0} 编辑了你订阅的帖子',
            [ForumLanguageKey.NotificationType_post_subscribed_delete]: '{0} 删除了你订阅的帖子',
            [ForumLanguageKey.NotificationType_suggestion_status_rejected]: '{0} 将你的建议标记为已拒绝',
            [ForumLanguageKey.NotificationType_suggestion_status_adopted]: '{0} 将你的建议标记为已采纳',
            [ForumLanguageKey.NotificationType_suggestion_status_not_adopted]: '{0} 将你的建议标记为待审核',
            [ForumLanguageKey.NotificationType_suggestion_status_in_progress]: '{0} 将你的建议标记为进行中',
            [ForumLanguageKey.NotificationType_bug_status_closed]: '{0} 将你的 Bug 报告标记为已关闭',
            [ForumLanguageKey.NotificationType_bug_status_open]: '{0} 将你的 Bug 报告标记为已开启',
            [ForumLanguageKey.NotificationType_qa_status_resolved]: '{0} 将你的问答标记为已解决',
            [ForumLanguageKey.NotificationType_qa_status_open]: '{0} 将你的问答标记为待解决',
            [ForumLanguageKey.NotificationType_help_status_solved]: '{0} 将你的求助标记为已解决',
            [ForumLanguageKey.NotificationType_help_status_unsolved]: '{0} 将你的求助标记为待解决',
            [ForumLanguageKey.NotificationType_discussion_status_open]: '{0} 将你的讨论帖状态改为开放中',
            [ForumLanguageKey.NotificationType_discussion_status_closed]: '{0} 将你的讨论帖状态改为已关闭',
            [ForumLanguageKey.NotificationType_priority_changed]: '{0} 修改了帖子的优先级',
            [ForumLanguageKey.NotificationType_producer_read_post]: '{0} 阅读了你的帖子',
            [ForumLanguageKey.NotificationType_bug_status_not_exist]: '{0} 将你的 Bug 报告标记为「不存在」',
            [ForumLanguageKey.NotificationType_bug_status_cannot_reproduce]: '{0} 将你的 Bug 报告标记为「无法复现」',
            [ForumLanguageKey.NotificationType_bug_status_unclear]: '{0} 将你的 Bug 报告标记为「描述不清晰」',
            [ForumLanguageKey.NotificationType_bug_status_not_a_bug]: '{0} 将你的 Bug 报告标记为「非 Bug」',
            [ForumLanguageKey.BugNotExist]: '不存在',
            [ForumLanguageKey.BugCannotReproduce]: '无法复现',
            [ForumLanguageKey.BugUnclear]: '描述不清晰',
            [ForumLanguageKey.BugNotABug]: '非 Bug',
            [ForumLanguageKey.TagBugNotExist]: '不存在',
            [ForumLanguageKey.TagBugCannotReproduce]: '无法复现',
            [ForumLanguageKey.TagBugUnclear]: '描述不清晰',
            [ForumLanguageKey.TagBugNotABug]: '非 Bug',
            [ForumLanguageKey.PostNotReadByDevTeam]: '制作人未查看',
            [ForumLanguageKey.PostReadByDevTeam]: '制作人已阅读',
            [ForumLanguageKey.LastEditedByText]: '最近改动由 {0} 修改',
            [ForumLanguageKey.ClearCommentsOnEdit]: '编辑后自动剔除所有评论',

        },
        en: {
            // 首页
            [ForumLanguageKey.TabLatest]: 'Latest',
            [ForumLanguageKey.TabHot]: 'Hot',
            [ForumLanguageKey.TabBest]: 'Top',
            [ForumLanguageKey.TabEssence]: 'Essence',
            [ForumLanguageKey.TabPriority]: 'Priority',
            [ForumLanguageKey.NoPosts]: 'No posts yet',

            // 标签
            [ForumLanguageKey.TagAnnouncement]: 'Announcements',
            [ForumLanguageKey.TagDiscussion]: 'Discussion',
            [ForumLanguageKey.TagStrategy]: 'Guides',
            [ForumLanguageKey.TagShowcase]: 'Showcase',
            [ForumLanguageKey.TagBug]: 'Bug',
            [ForumLanguageKey.TagQA]: 'Q&A',
            [ForumLanguageKey.TagSuggestion]: 'Suggestion',
            [ForumLanguageKey.TagHelp]: 'Help',
            [ForumLanguageKey.TagResource]: 'Resources',

            // 帖子
            [ForumLanguageKey.CreatePost]: 'New Post',
            [ForumLanguageKey.EditPost]: 'Edit',
            [ForumLanguageKey.DeletePost]: 'Delete',
            [ForumLanguageKey.Reply]: 'Reply',
            [ForumLanguageKey.CancelReply]: 'Cancel Reply',
            [ForumLanguageKey.Submit]: 'Submit',

            // 评论
            [ForumLanguageKey.AddComment]: 'Add Comment',
            [ForumLanguageKey.ReplyTo]: 'Reply to @',
            [ForumLanguageKey.ReplyToWithContent]: 'Reply to @{0}: ',
            [ForumLanguageKey.Cancel]: 'Cancel',
            [ForumLanguageKey.Delete]: 'Delete',
            [ForumLanguageKey.NoComments]: 'No comments yet',

            // 编辑器
            [ForumLanguageKey.WriteMarkdown]: 'Markdown',
            [ForumLanguageKey.WriteRichText]: 'Rich Text',
            [ForumLanguageKey.EditorTitle]: 'Title',
            [ForumLanguageKey.EditorContent]: 'Content',
            [ForumLanguageKey.EditorPreview]: 'Preview',
            [ForumLanguageKey.EditorImage]: 'Image',
            [ForumLanguageKey.EditorLink]: 'Link',
            [ForumLanguageKey.EditorEmoji]: 'Emoji',
            [ForumLanguageKey.EditorBold]: 'Bold',
            [ForumLanguageKey.EditorStrike]: 'Strikethrough',
            [ForumLanguageKey.EditorColor]: 'Font Color',
            [ForumLanguageKey.SearchPlaceholder]: 'Search posts...',

            // 状态标签
            [ForumLanguageKey.BugOpen]: 'Open',
            [ForumLanguageKey.BugClosed]: 'Closed',
            [ForumLanguageKey.QAOpen]: 'Unresolved',
            [ForumLanguageKey.QAResolved]: 'Resolved',
            [ForumLanguageKey.SuggestionAdopted]: 'Adopted',
            [ForumLanguageKey.SuggestionNotAdopted]: 'Pending Review',
            [ForumLanguageKey.SuggestionRejected]: 'Rejected',
            [ForumLanguageKey.SuggestionInProgress]: 'In Progress',
            [ForumLanguageKey.HelpSolved]: 'Solved',
            [ForumLanguageKey.HelpUnsolved]: 'Unsolved',
            [ForumLanguageKey.DiscussionOpen]: 'Open',
            [ForumLanguageKey.DiscussionClosed]: 'Closed',
            [ForumLanguageKey.PostPinned]: 'Pinned',
            [ForumLanguageKey.PostEssence]: 'Essence',

            // 标签筛选
            [ForumLanguageKey.TagAll]: 'All',
            [ForumLanguageKey.TagBugAll]: 'All',
            [ForumLanguageKey.TagBugOpen]: 'Open',
            [ForumLanguageKey.TagBugClosed]: 'Closed',
            [ForumLanguageKey.TagQAAll]: 'All',
            [ForumLanguageKey.TagQAOpen]: 'Unresolved',
            [ForumLanguageKey.TagQAResolved]: 'Resolved',
            [ForumLanguageKey.TagSuggestionAll]: 'All',
            [ForumLanguageKey.TagSuggestionAdopted]: 'Adopted',
            [ForumLanguageKey.TagSuggestionNotAdopted]: 'Pending Review',
            [ForumLanguageKey.TagSuggestionRejected]: 'Rejected',
            [ForumLanguageKey.TagSuggestionInProgress]: 'In Progress',
            [ForumLanguageKey.TagHelpAll]: 'All',
            [ForumLanguageKey.TagHelpSolved]: 'Solved',
            [ForumLanguageKey.TagHelpUnsolved]: 'Unsolved',
            [ForumLanguageKey.TagDiscussionAll]: 'All',
            [ForumLanguageKey.TagDiscussionOpen]: 'Open',
            [ForumLanguageKey.TagDiscussionClosed]: 'Closed',

            // 分页
            [ForumLanguageKey.Total]: '{0} in total',
            [ForumLanguageKey.Page]: 'Page {0}',

            // 用户
            [ForumLanguageKey.Login]: 'Login',
            [ForumLanguageKey.Username]: 'Username',
            [ForumLanguageKey.Password]: 'Password',
            [ForumLanguageKey.ConfirmPassword]: 'Re-enter password',
            [ForumLanguageKey.Register]: 'Register',
            [ForumLanguageKey.Logout]: 'Logout',
            [ForumLanguageKey.Welcome]: 'Welcome',
            [ForumLanguageKey.UserInfo]: 'Profile',

            // 消息
            [ForumLanguageKey.Loading]: 'Loading...',
            [ForumLanguageKey.FailedToLoad]: 'Failed to load',
            [ForumLanguageKey.FailedToCreate]: 'Failed to create',
            [ForumLanguageKey.FailedToDelete]: 'Failed to delete',
            [ForumLanguageKey.SuccessCreated]: 'Created successfully',
            [ForumLanguageKey.SuccessDeleted]: 'Deleted successfully',
            [ForumLanguageKey.ConfirmDeletePost]: 'Delete this post?',
            [ForumLanguageKey.ConfirmDeleteComment]: 'Delete this comment?',
            [ForumLanguageKey.LoginRequired]: 'Please login first',

            // 注册校验
            [ForumLanguageKey.UsernameRequired]: 'Please enter a username',
            [ForumLanguageKey.UsernameTooShort]: 'Username must be at least 2 characters',
            [ForumLanguageKey.PasswordMismatch]: 'The two passwords do not match',

            // 帖子信息
            [ForumLanguageKey.Author]: 'Author',
            [ForumLanguageKey.Views]: 'Views',
            [ForumLanguageKey.Comments]: 'Comments',
            [ForumLanguageKey.Likes]: 'Likes',
            [ForumLanguageKey.ContentPreviewEmpty]: 'No content',

            // 搜索
            [ForumLanguageKey.SearchTitle]: 'Search',
            [ForumLanguageKey.SearchNoResults]: 'No results found',
            [ForumLanguageKey.SearchResults]: 'Search Results',
            [ForumLanguageKey.SearchResultCount]: '{0} results found',

            // 通用
            [ForumLanguageKey.Confirm]: 'Confirm',
            [ForumLanguageKey.OK]: 'OK',
            [ForumLanguageKey.Back]: 'Back',
            [ForumLanguageKey.Save]: 'Save',
            [ForumLanguageKey.Close]: 'Close',

            [ForumLanguageKey.Unknown]: 'Unknown',
            [ForumLanguageKey.Uncategorized]: 'Uncategorized',
            [ForumLanguageKey.LoadingFailed]: 'Loading failed, please try again',
            [ForumLanguageKey.ViewCount]: '{0} views',
            [ForumLanguageKey.LikeCount]: '{0} likes',
            [ForumLanguageKey.CommentCount]: '{0} comments',
            [ForumLanguageKey.ReplyComment]: 'Reply ',
            [ForumLanguageKey.Pinned]: 'Pinned',
            [ForumLanguageKey.Essence]: 'Essence',
            [ForumLanguageKey.BugReport]: 'Bug Report',
            [ForumLanguageKey.BugFixed]: 'Bug Fixed',

            [ForumLanguageKey.FilterAll]: 'All',
            [ForumLanguageKey.Open]: 'Open',
            [ForumLanguageKey.Closed]: 'Closed',
            [ForumLanguageKey.Unresolved]: 'Unresolved',
            [ForumLanguageKey.Resolved]: 'Resolved',

            [ForumLanguageKey.BugStatusTitle]: 'Bug Status',
            [ForumLanguageKey.BugOpenLabel]: 'Open',
            [ForumLanguageKey.BugClosedLabel]: 'Closed',

            [ForumLanguageKey.QAStatusTitle]: 'QA Status',
            [ForumLanguageKey.QAOpenLabel]: 'Unresolved',
            [ForumLanguageKey.QAResolvedLabel]: 'Resolved',

            [ForumLanguageKey.SuggestionStatusTitle]: 'Suggestion Status',
            [ForumLanguageKey.SuggestionAdoptedLabel]: 'Adopted',
            [ForumLanguageKey.SuggestionNotAdoptedLabel]: 'Pending Review',
            [ForumLanguageKey.SuggestionRejectedLabel]: 'Rejected',
            [ForumLanguageKey.SuggestionInProgressLabel]: 'In Progress',

            [ForumLanguageKey.AdminDisplayName]: 'Dev Team',

            [ForumLanguageKey.HelpStatusTitle]: 'Help Status',
            [ForumLanguageKey.HelpSolvedLabel]: 'Solved',
            [ForumLanguageKey.HelpUnsolvedLabel]: 'Unsolved',

            [ForumLanguageKey.CommentReplyLabel]: 'Reply ',
            [ForumLanguageKey.CancelReplyComment]: 'Cancel',

            // 导航
            [ForumLanguageKey.BrandName]: 'GameMagic',
            [ForumLanguageKey.NavForum]: 'Forum',
            [ForumLanguageKey.NavGame]: 'Game',
            [ForumLanguageKey.NavQQGroup]: 'Join QQ Group',
            [ForumLanguageKey.NavAboutDeveloper]: 'About the Developer',
            [ForumLanguageKey.NavTags]: 'Tags',
            [ForumLanguageKey.NavInfo]: 'Info',

            // 侧边栏
            [ForumLanguageKey.SidebarTags]: 'Tags',
            [ForumLanguageKey.SidebarInfo]: 'Info',
            [ForumLanguageKey.SidebarDescription]: 'GameMagic community — discuss game guides, share creations, and report issues.',
            [ForumLanguageKey.SidebarRule]: 'Please follow the community guidelines and be respectful.',

            // 时间
            [ForumLanguageKey.LoadMore]: 'Load more',
            [ForumLanguageKey.PostCount]: 'Posts',
            [ForumLanguageKey.MomentAgo]: 'just now',
            [ForumLanguageKey.MomentMinute]: '{0} min ago',
            [ForumLanguageKey.MomentHour]: '{0} hr ago',
            [ForumLanguageKey.MomentDay]: '{0} days ago',
            [ForumLanguageKey.MomentMonth]: '{0} months ago',

            // 时间
            [ForumLanguageKey.PostedAt]: 'Posted at',
            [ForumLanguageKey.EditedAt]: 'Edited at',

            // 分享
            [ForumLanguageKey.Share]: 'Share',
            [ForumLanguageKey.CopyLink]: 'Copy Link',
            [ForumLanguageKey.LinkCopied]: 'Link Copied',
            [ForumLanguageKey.ShareCopyFailed]: 'Copy failed — please select and copy the link manually',

            // 登录提示
            [ForumLanguageKey.LoginHint]: 'Username and password are the same as in the game',

            // 通知
            [ForumLanguageKey.NotificationTitle]: 'Notifications',
            [ForumLanguageKey.NotificationTabAll]: 'All',
            [ForumLanguageKey.NotificationTabUnread]: 'Unread',
            [ForumLanguageKey.NotificationEmpty]: 'No notifications',
            [ForumLanguageKey.NotificationNoUnread]: 'No unread notifications',
            [ForumLanguageKey.NotificationMarkAsRead]: 'Mark as read',
            [ForumLanguageKey.NotificationMarkAllRead]: 'Mark all as read',
            [ForumLanguageKey.NotificationType_comment_post]: '{0} commented on your post',
            [ForumLanguageKey.NotificationType_reply_comment]: '{0} replied to your comment',
            [ForumLanguageKey.NotificationType_like_post]: '{0} liked your post',
            [ForumLanguageKey.NotificationType_share_post]: '{0} shared your post',
            [ForumLanguageKey.NotificationType_new_post]: '{0} created a new post',
            [ForumLanguageKey.NotificationType_new_comment]: '{0} created a new comment',
            [ForumLanguageKey.NotificationType_edit_post]: '{0} edited your post',
            [ForumLanguageKey.NotificationType_delete_post]: '{0} deleted your post',
            [ForumLanguageKey.NotificationType_delete_comment]: '{0} deleted your comment',
            [ForumLanguageKey.NotificationType_admin_edit_post]: '{0} edited a post',
            [ForumLanguageKey.NotificationType_admin_delete_post]: '{0} deleted a post',
            [ForumLanguageKey.NotificationClearAll]: 'Clear All',
            [ForumLanguageKey.NotificationClearAllConfirm]: 'Are you sure you want to clear all notifications?',

            // 优先级
            [ForumLanguageKey.PriorityLow]: 'Priority: Low',
            [ForumLanguageKey.PriorityMedium]: 'Priority: Medium',
            [ForumLanguageKey.PriorityHigh]: 'Priority: High',
            [ForumLanguageKey.PriorityLabel]: 'Priority',

            // 操作失败
            [ForumLanguageKey.FailedToUpdate]: 'Operation failed',
            [ForumLanguageKey.PostDeletedOrNotAvailable]: 'This post may have been deleted or is no longer available',

            // 订阅
            [ForumLanguageKey.Subscribe]: 'Subscribe',
            [ForumLanguageKey.Subscribed]: 'Subscribed',
            [ForumLanguageKey.SubscribeConfirm]: 'After subscribing, you will receive notifications when this post has new comments, is edited or deleted. Continue?',
            [ForumLanguageKey.SuccessSubscribed]: 'Subscribed successfully',
            [ForumLanguageKey.SuccessUnsubscribed]: 'Unsubscribed successfully',

            // 订阅通知类型
            [ForumLanguageKey.NotificationType_post_subscribed_comment]: '{0} commented on a post you subscribed to',
            [ForumLanguageKey.NotificationType_post_subscribed_edit]: '{0} edited a post you subscribed to',
            [ForumLanguageKey.NotificationType_post_subscribed_delete]: '{0} deleted a post you subscribed to',
            [ForumLanguageKey.NotificationType_suggestion_status_rejected]: '{0} marked your suggestion as rejected',
            [ForumLanguageKey.NotificationType_suggestion_status_adopted]: '{0} marked your suggestion as adopted',
            [ForumLanguageKey.NotificationType_suggestion_status_not_adopted]: '{0} marked your suggestion as pending review',
            [ForumLanguageKey.NotificationType_suggestion_status_in_progress]: '{0} marked your suggestion as in progress',
            [ForumLanguageKey.NotificationType_bug_status_closed]: '{0} marked your bug report as closed',
            [ForumLanguageKey.NotificationType_bug_status_open]: '{0} marked your bug report as open',
            [ForumLanguageKey.NotificationType_qa_status_resolved]: '{0} marked your question as resolved',
            [ForumLanguageKey.NotificationType_qa_status_open]: '{0} marked your question as open',
            [ForumLanguageKey.NotificationType_help_status_solved]: '{0} marked your help request as solved',
            [ForumLanguageKey.NotificationType_help_status_unsolved]: '{0} marked your help request as unsolved',
            [ForumLanguageKey.NotificationType_discussion_status_open]: '{0} reopened your discussion post',
            [ForumLanguageKey.NotificationType_discussion_status_closed]: '{0} closed your discussion post',
            [ForumLanguageKey.NotificationType_priority_changed]: '{0} changed the post priority',
            [ForumLanguageKey.NotificationType_producer_read_post]: '{0} read your post',
            [ForumLanguageKey.NotificationType_bug_status_not_exist]: '{0} marked your bug report as not exist',
            [ForumLanguageKey.NotificationType_bug_status_cannot_reproduce]: '{0} marked your bug report as cannot reproduce',
            [ForumLanguageKey.NotificationType_bug_status_unclear]: '{0} marked your bug report as unclear',
            [ForumLanguageKey.NotificationType_bug_status_not_a_bug]: '{0} marked your bug report as not a bug',
            [ForumLanguageKey.BugNotExist]: 'Not Exist',
            [ForumLanguageKey.BugCannotReproduce]: 'Cannot Reproduce',
            [ForumLanguageKey.BugUnclear]: 'Unclear',
            [ForumLanguageKey.BugNotABug]: 'Not a Bug',
            [ForumLanguageKey.TagBugNotExist]: 'Not Exist',
            [ForumLanguageKey.TagBugCannotReproduce]: 'Cannot Reproduce',
            [ForumLanguageKey.TagBugUnclear]: 'Unclear',
            [ForumLanguageKey.TagBugNotABug]: 'Not a Bug',
            [ForumLanguageKey.PostNotReadByDevTeam]: 'Not viewed by producer',
            [ForumLanguageKey.PostReadByDevTeam]: 'Viewed by producer',
            [ForumLanguageKey.LastEditedByText]: 'Recent change by {0}',
            [ForumLanguageKey.ClearCommentsOnEdit]: 'Auto-clear all comments on edit',

        },
    };
}
