export enum ForumLanguageKey {
    // 首页
    TabLatest = 0,
    TabHot,
    TabBest,
    TabEssence,
    TabPriority,
    LoadMore,
    NoPosts,
    PostCount,

    // 标签
    TagAnnouncement,
    TagDiscussion,
    TagStrategy,
    TagShowcase,
    TagSuggestion,
    TagBug,
    TagQA,
    TagHelp,
    TagResource,

    // 帖子操作
    CreatePost,
    EditPost,
    DeletePost,
    Reply,
    CancelReply,
    Submit,

    // 评论
    AddComment,
    ReplyTo,
    ReplyToWithContent,
    CancelReplyComment,
    Delete,
    NoComments,

    // 编辑器
    WriteMarkdown,
    WriteRichText,
    EditorTitle,
    EditorContent,
    EditorPreview,
    EditorImage,
    EditorLink,
    EditorEmoji,
    SearchPlaceholder,

    // 状态标签
    BugOpen,
    BugClosed,
    QAOpen,
    QAResolved,
    SuggestionAdopted,
    // TODO: rename key to match "PendingReview" semantics
    SuggestionNotAdopted,
    SuggestionRejected,
    SuggestionInProgress,
    HelpSolved,
    HelpUnsolved,
    DiscussionOpen,
    DiscussionClosed,
    PostPinned,
    PostEssence,

    // 标签
    TagAll,
    TagBugAll,
    TagBugOpen,
    TagBugClosed,
    TagQAAll,
    TagQAOpen,
    TagQAResolved,
    TagSuggestionAll,
    TagSuggestionAdopted,
    // TODO: rename key to match "PendingReview" semantics
    TagSuggestionNotAdopted,
    TagSuggestionRejected,
    TagSuggestionInProgress,
    TagHelpAll,
    TagHelpSolved,
    TagHelpUnsolved,
    TagDiscussionAll,
    TagDiscussionOpen,
    TagDiscussionClosed,

    // 排序
    SortLatest,
    SortHot,
    SortBest,

    // 分页
    Total,
    Page,

    // 用户操作
    Login,
    Username,
    Password,
    ConfirmPassword,
    Register,
    Logout,
    Welcome,
    UserInfo,

    // 消息/错误
    Loading,
    FailedToLoad,
    FailedToCreate,
    FailedToDelete,
    SuccessCreated,
    SuccessDeleted,
    ConfirmDeletePost,
    ConfirmDeleteComment,
    LoginRequired,

    // 注册校验
    UsernameRequired,
    UsernameTooShort,
    PasswordMismatch,

    // 帖子
    Author,
    Views,
    Comments,
    Likes,
    ContentPreviewEmpty,

    // 搜索（search）
    SearchTitle,
    SearchNoResults,
    SearchResults,
    SearchResultCount,

    // 用户页
    UserPosts,
    UserJoined,

    // 通用
    Confirm,
    Cancel,
    OK,
    Back,
    Save,
    Close,

    // 通配
    Unknown,
    Uncategorized,
    MomentAgo,
    MomentMinute,
    MomentHour,
    MomentDay,
    MomentMonth,
    LoadingFailed,
    ViewCount,
    LikeCount,
    CommentCount,
    ReplyComment,
    Pinned,
    Essence,
    BugReport,
    BugFixed,

    // 标签筛选
    FilterAll,
    Open,
    Closed,
    Unresolved,
    Resolved,

    // 举报故障
    BugStatusTitle,
    BugOpenLabel,
    BugClosedLabel,

    // 问答状态
    QAStatusTitle,
    QAOpenLabel,
    QAResolvedLabel,

    // 建议状态
    SuggestionStatusTitle,
    SuggestionAdoptedLabel,
    // TODO: rename key to match "PendingReview" semantics
    SuggestionNotAdoptedLabel,
    SuggestionRejectedLabel,
    SuggestionInProgressLabel,
    AdminDisplayName,

    // 求助状态
    HelpStatusTitle,
    HelpSolvedLabel,
    HelpUnsolvedLabel,

    // CommentItem
    CommentReplyLabel,

    // 导航
    BrandName,
    NavForum,
    NavGame,
    NavQQGroup,
    NavAboutDeveloper,
    NavTags,
    NavInfo,

    // 侧边栏
    SidebarTags,
    SidebarInfo,
    SidebarDescription,
    SidebarRule,

    // 时间
    PostedAt,
    EditedAt,

    // 分享
    Share,
    CopyLink,
    LinkCopied,
    ShareCopyFailed,

    // 登录提示
    LoginHint,

    // 通知
    NotificationTitle,
    NotificationTabAll,
    NotificationTabUnread,
    NotificationEmpty,
    NotificationNoUnread,
    NotificationMarkAsRead,
    NotificationMarkAllRead,
    NotificationType_comment_post,
    NotificationType_reply_comment,
    NotificationType_like_post,
    NotificationType_share_post,
    NotificationType_new_post,
    NotificationType_new_comment,
    NotificationType_edit_post,
    NotificationType_delete_post,
    NotificationType_delete_comment,
    NotificationType_admin_edit_post,
    NotificationType_admin_delete_post,
    NotificationType_suggestion_status_rejected,
    NotificationType_suggestion_status_adopted,
    NotificationType_suggestion_status_not_adopted,
    NotificationType_suggestion_status_in_progress,
    NotificationType_bug_status_closed,
    NotificationType_bug_status_open,
    NotificationType_qa_status_resolved,
    NotificationType_qa_status_open,
    NotificationType_help_status_solved,
    NotificationType_help_status_unsolved,
    NotificationType_discussion_status_open,
    NotificationType_discussion_status_closed,
    NotificationType_priority_changed,

    // 清空
    NotificationClearAll,
    NotificationClearAllConfirm,

    // 优先级
    PriorityLow,
    PriorityMedium,
    PriorityHigh,
    PriorityLabel,

    // 通用操作失败
    FailedToUpdate,

    // 帖子可能已被删除
    PostDeletedOrNotAvailable,

    // 订阅
    Subscribe,
    Subscribed,
    SubscribeConfirm,
    SuccessSubscribed,
    SuccessUnsubscribed,

    // 订阅通知类型
    NotificationType_post_subscribed_comment,
    NotificationType_post_subscribed_edit,
    NotificationType_post_subscribed_delete,

    // Bug 状态扩展（4 种新状态）
    BugNotExist,
    BugCannotReproduce,
    BugUnclear,
    BugNotABug,
    TagBugNotExist,
    TagBugCannotReproduce,
    TagBugUnclear,
    TagBugNotABug,
    NotificationType_bug_status_not_exist,
    NotificationType_bug_status_cannot_reproduce,
    NotificationType_bug_status_unclear,
    NotificationType_bug_status_not_a_bug,

    // 贴文阅读状态
    PostNotReadByDevTeam,
    PostReadByDevTeam,
    NotificationType_producer_read_post,

    // 编辑标记
    LastEditedByText,
    ClearCommentsOnEdit,

    // 编辑器文字格式（追加，避免既有 key 数值漂移）
    EditorBold,
    EditorStrike,
    EditorColor,
}
