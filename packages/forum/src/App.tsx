import React, { useEffect } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ConfigProvider, theme, App as AntApp } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import { HelmetProvider } from 'react-helmet-async';
import { Provider } from 'react-redux';
import { setLanguage, useForumI18n } from './i18n/useForumI18n';
import { detectForumLanguage } from './i18n/language';
import { store } from './store';
import { useAppDispatch } from './store/hooks';
import { initAuth } from './store/authSlice';
import { fetchTags } from './store/forumSlice';
import { ForumLayout } from './components/layout/ForumLayout';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { TagPostsPage } from './pages/TagPostsPage';
import { PostDetailPage } from './pages/PostDetailPage';
import { PostNewPage } from './pages/PostNewPage';
import { PostEditPage } from './pages/PostEditPage';
import { SearchPage } from './pages/SearchPage';
import { UserPage } from './pages/UserPage';
import { migrateDefaultPriority } from './api/forumService';

function AppInner() {
    const { currentLang } = useForumI18n();
    const dispatch = useAppDispatch();

    // Initialize auth state and tags on mount
    useEffect(() => {
        dispatch(initAuth());
        dispatch(fetchTags());

        // 一次性迁移：为旧帖补上默认优先级（仅一次，localStorage 防重）
        const migrationKey = 'gm_forum_priority_migration_done';
        if (!localStorage.getItem(migrationKey)) {
            migrateDefaultPriority().then(() => {
                localStorage.setItem(migrationKey, '1');
            }).catch(() => {
                // 静默失败，下次加载重试
            });
        }
    }, [dispatch]);

    return (
        <ConfigProvider
            locale={currentLang === 'en' ? enUS : zhCN}
            theme={{
                algorithm: theme.darkAlgorithm,
                token: {
                    colorPrimary: '#58a6ff',
                    colorBgBase: '#0d1117',
                    colorTextBase: '#c9d1d9',
                    borderRadius: 8,
                },
            }}
        >
            <AntApp>
                <HashRouter>
                    <Routes>
                        {/* 登录页不套 ForumLayout；注册入口已关闭（D2=B） */}
                        <Route path="/login" element={<LoginPage />} />
                        <Route path="/register" element={<Navigate to="/login" replace />} />

                        {/* 论坛主体路由 */}
                        <Route element={<ForumLayout />}>
                            <Route path="/" element={<HomePage />} />
                            <Route path="/tag/:tagName" element={<TagPostsPage />} />
                            <Route path="/post/new" element={<PostNewPage />} />
                            <Route path="/post/:postId" element={<PostDetailPage />} />
                            <Route path="/post/:postId/edit" element={<PostEditPage />} />
                            <Route path="/search" element={<SearchPage />} />
                            <Route path="/user/:userId" element={<UserPage />} />
                            <Route path="*" element={<Navigate to="/" replace />} />
                        </Route>
                    </Routes>
                </HashRouter>
            </AntApp>
        </ConfigProvider>
    );
}

export default function App() {
    setLanguage(detectForumLanguage());
    return (
        <HelmetProvider>
            <Provider store={store}>
                <AppInner />
            </Provider>
        </HelmetProvider>
    );
}
