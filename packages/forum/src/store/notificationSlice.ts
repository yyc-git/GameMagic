import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import type { ForumNotification } from '../types';
import * as ForumService from '../api/forumService';

export interface PaginationInfo {
    page: number;
    pageSize: number;
    total: number;
}

export interface NotificationState {
    notifications: ForumNotification[];
    unreadCount: number;
    loading: boolean;
    pagination: PaginationInfo;
}

const initialState: NotificationState = {
    notifications: [],
    unreadCount: 0,
    loading: false,
    pagination: {
        page: 1,
        pageSize: 20,
        total: 0,
    },
};

/**
 * Fetch notifications for the current user, paginated.
 */
export const fetchNotifications = createAsyncThunk(
    'notifications/fetchNotifications',
    async ({ username, page, pageSize, unreadOnly }: {
        username: string;
        page?: number;
        pageSize?: number;
        unreadOnly?: boolean;
    }) => {
        const result = await ForumService.getNotifications(username, page || 1, pageSize || 20, unreadOnly || false);
        return result;
    },
);

/**
 * Fetch the unread notification count for the current user.
 */
export const fetchUnreadCount = createAsyncThunk(
    'notifications/fetchUnreadCount',
    async (username: string) => {
        const count = await ForumService.getUnreadCount(username);
        return count;
    },
);

/**
 * Mark a single notification as read.
 */
export const markAsRead = createAsyncThunk(
    'notifications/markAsRead',
    async (notificationId: string) => {
        await ForumService.markAsRead(notificationId);
        return notificationId;
    },
);

/**
 * Mark all notifications as read for the given username.
 */
export const markAllAsRead = createAsyncThunk(
    'notifications/markAllAsRead',
    async (username: string) => {
        await ForumService.callNotificationCloudFunction('markAllRead', username);
        return username;
    },
);

/**
 * Mark all notifications of a post as read (for the current user).
 * 打开帖文时同步将该帖文所有未读通知置为已读。
 */
export const markAsReadByPost = createAsyncThunk(
    'notifications/markAsReadByPost',
    async ({ username, postId }: { username: string; postId: string }) => {
        await ForumService.markAsReadByPost(username, postId);
        // best-effort：服务端写库成功后拉取一次真实未读数，作为本地乐观更新的兜底
        let serverUnread: number | undefined;
        try {
            serverUnread = await ForumService.getUnreadCount(username);
        } catch (e) {
            // 失败返回 undefined，reducer 中不兜底，保持原逻辑
            serverUnread = undefined;
        }
        return { username, postId, serverUnread };
    },
);

/**
 * Clear all notifications for the given username.
 */
export const clearAllNotifications = createAsyncThunk(
    'notifications/clearAllNotifications',
    async (username: string) => {
        await ForumService.callNotificationCloudFunction('clearAll', username);
        return username;
    },
);

const notificationSlice = createSlice({
    name: 'notifications',
    initialState,
    reducers: {
        clearNotifications(state) {
            state.notifications = [];
            state.unreadCount = 0;
            state.pagination = { page: 1, pageSize: 20, total: 0 };
        },
        decrementUnreadCount(state) {
            if (state.unreadCount > 0) state.unreadCount -= 1;
        },
        setUnreadCount(state, action: PayloadAction<number>) {
            state.unreadCount = action.payload;
        },
    },
    extraReducers: (builder) => {
        builder
            // fetchNotifications
            .addCase(fetchNotifications.pending, (state) => {
                state.loading = true;
                state.pagination = { page: 1, pageSize: 20, total: 0 };
            })
            .addCase(fetchNotifications.fulfilled, (state, action) => {
                // page=1 时完全替换，page>1 时追加
                if (action.payload.page > 1) {
                    state.notifications = [...state.notifications, ...action.payload.notifications];
                } else {
                    state.notifications = action.payload.notifications;
                }
                state.pagination = {
                    page: action.payload.page,
                    pageSize: action.payload.pageSize,
                    total: action.payload.total,
                };
                state.loading = false;
            })
            .addCase(fetchNotifications.rejected, (state) => {
                state.loading = false;
            })
            // fetchUnreadCount
            .addCase(fetchUnreadCount.fulfilled, (state, action) => {
                state.unreadCount = action.payload;
            })
            // markAsRead — optimistically remove from unread state
            .addCase(markAsRead.fulfilled, (state, action) => {
                const id = action.payload;
                const notif = state.notifications.find((n) => n._id === id);
                if (notif) {
                    notif.isRead = true;
                    if (state.unreadCount > 0) state.unreadCount -= 1;
                }
            })
            // markAllAsRead — optimistically mark all as read
            .addCase(markAllAsRead.fulfilled, (state) => {
                state.notifications.forEach((n) => { n.isRead = true; });
                state.unreadCount = 0;
            })
            // markAsReadByPost — optimistic update on pending: immediately mark same-post notifications as read
            // 打开帖文瞬间数字就减少，不依赖云函数往返完成
            .addCase(markAsReadByPost.pending, (state, action) => {
                const { postId } = action.meta.arg;
                let marked = 0;
                state.notifications.forEach((n) => {
                    if (n.postId === postId && !n.isRead) {
                        n.isRead = true;
                        marked += 1;
                    }
                });
                if (marked > 0) {
                    state.unreadCount = state.unreadCount > marked ? state.unreadCount - marked : 0;
                }
            })
            // markAsReadByPost — server calibration on fulfilled (防云函数失败导致的乐观错误)
            .addCase(markAsReadByPost.fulfilled, (state, action) => {
                const { postId, serverUnread } = action.payload;
                let marked = 0;
                state.notifications.forEach((n) => {
                    if (n.postId === postId && !n.isRead) {
                        n.isRead = true;
                        marked += 1;
                    }
                });
                if (marked > 0) {
                    state.unreadCount = state.unreadCount > marked ? state.unreadCount - marked : 0;
                } else if (serverUnread !== undefined) {
                    // 本地无该帖通知列表（未打开过抽屉）时，直接用服务端真实未读数兜底
                    state.unreadCount = serverUnread;
                }
            })
            // clearAllNotifications — clear all local state
            .addCase(clearAllNotifications.fulfilled, (state) => {
                state.notifications = [];
                state.unreadCount = 0;
                state.pagination = { page: 1, pageSize: 20, total: 0 };
            });
    },
});

export const { clearNotifications, decrementUnreadCount, setUnreadCount } = notificationSlice.actions;
export default notificationSlice.reducer;
