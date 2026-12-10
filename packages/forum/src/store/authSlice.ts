import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { createInstance } from 'localforage';
import { ADMIN_USERNAME } from '../constants';
import { verifyAdminPassword } from '../api/adminAuth';
import { ensureAdminUser } from '../api/forumService';

export const localforageStore = createInstance({ name: 'store_backend_temp' });

export interface AuthState {
    isLoggedIn: boolean;
    username: string | null;
    loading: boolean;
    error: string | null;
}

const initialState: AuthState = {
    isLoggedIn: false,
    username: null,
    loading: true,
    error: null,
};

interface LoginPayload {
    username: string;
    password: string;
}

/**
 * Initialize auth state from localforage (called on app mount).
 *
 * 只认 `ForumLoginedUserName`，且仅接受 `admin`：
 * 旧 GTS 登录态 / 游戏登录态一律视为未登录，避免串入 GameMagic 论坛。
 */
export const initAuth = createAsyncThunk(
    'auth/initAuth',
    async (_, { rejectWithValue }) => {
        try {
            const storedForumUser = await localforageStore.getItem<string>('ForumLoginedUserName');
            if (storedForumUser === ADMIN_USERNAME) {
                return { username: ADMIN_USERNAME };
            }
            return rejectWithValue('Not logged in');
        } catch (e: any) {
            return rejectWithValue(e?.message || 'Init failed');
        }
    }
);

/**
 * 单账号登录（D2=B）：仅 admin，口令用构建期注入的 PBKDF2 盐+哈希做前端比对。
 * 成功后持久化 `ForumLoginedUserName`，并幂等 upsert `role='admin'` 用户记录（D10）。
 * 失败不写任何持久态。
 */
export const loginUser = createAsyncThunk(
    'auth/login',
    async ({ username, password }: LoginPayload, { rejectWithValue }) => {
        try {
            if (username !== ADMIN_USERNAME) {
                return rejectWithValue('仅管理员可登录（Admin only）');
            }
            const ok = await verifyAdminPassword(username, password);
            if (!ok) {
                return rejectWithValue('密码错误（Password is wrong）');
            }
            await localforageStore.setItem('ForumLoginedUserName', ADMIN_USERNAME);
            // D10：首次登录 upsert；失败不阻塞登录（DB 暂不可用时仍是前端门禁）
            await ensureAdminUser().catch((err) => {
                console.warn('[auth] ensureAdminUser failed:', err);
            });
            return { username: ADMIN_USERNAME };
        } catch (e: any) {
            return rejectWithValue(e?.message || '登录失败（Login failed）');
        }
    }
);

/**
 * Logout user — removes persisted session from localforage.
 */
export const logoutUser = createAsyncThunk(
    'auth/logout',
    async () => {
        try {
            await localforageStore.removeItem('ForumLoginedUserName');
        } catch (_e) {
            // ignore localforage errors during logout
        }
    }
);

const authSlice = createSlice({
    name: 'auth',
    initialState,
    reducers: {
        setUser(state, action: PayloadAction<{ username: string }>) {
            state.isLoggedIn = true;
            state.username = action.payload.username;
            state.loading = false;
            state.error = null;
        },
        clearUser(state) {
            state.isLoggedIn = false;
            state.username = null;
            state.loading = false;
            state.error = null;
        },
        setLoading(state, action: PayloadAction<boolean>) {
            state.loading = action.payload;
        },
        setError(state, action: PayloadAction<string | null>) {
            state.error = action.payload;
        },
    },
    extraReducers: (builder) => {
        builder
            // initAuth
            .addCase(initAuth.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(initAuth.fulfilled, (state, action) => {
                state.isLoggedIn = true;
                state.username = action.payload.username;
                state.loading = false;
                state.error = null;
            })
            .addCase(initAuth.rejected, (state, action) => {
                state.isLoggedIn = false;
                state.username = null;
                state.loading = false;
                state.error = action.payload as string || 'Init failed';
            })
            // loginUser
            .addCase(loginUser.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(loginUser.fulfilled, (state, action) => {
                state.isLoggedIn = true;
                state.username = action.payload.username;
                state.loading = false;
                state.error = null;
            })
            .addCase(loginUser.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload as string || '登录失败（Login failed）';
            })
            // logoutUser
            .addCase(logoutUser.fulfilled, (state) => {
                state.isLoggedIn = false;
                state.username = null;
                state.loading = false;
                state.error = null;
            });
    },
});

export const { setUser, clearUser, setLoading, setError } = authSlice.actions;
export default authSlice.reducer;
