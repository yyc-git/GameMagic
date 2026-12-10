import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Input, Space, Dropdown } from 'antd';
import type { InputRef } from 'antd';
import { UserOutlined, LogoutOutlined, EditOutlined, LoginOutlined, SearchOutlined, CloseOutlined } from '@ant-design/icons';
import { useAppSelector, useAppDispatch } from '../../store/hooks';
import { logoutUser } from '../../store/authSlice';
import { useMessage } from '../../hooks/useAntdStatic';
import { useForumI18n, t, ForumLanguageKey, setLanguage, getCurrentLang } from '../../i18n/useForumI18n';
import { saveForumLanguage } from '../../i18n/language';
import { NotificationBell } from '../notification/NotificationBell';
import './Header.scss';

export function Header() {
    const message = useMessage();
    const { isLoggedIn, username } = useAppSelector((state) => state.auth);
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const [searchValue, setSearchValue] = useState('');
    const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
    const searchRef = useRef<InputRef>(null);
    const { t, currentLang } = useForumI18n();

    useEffect(() => {
        if (mobileSearchOpen) searchRef.current?.focus();
    }, [mobileSearchOpen]);

    const handleToggleLang = () => {
        const newLang = currentLang === 'zh' ? 'en' : 'zh';
        setLanguage(newLang);
        try { saveForumLanguage(newLang); } catch { /* localStorage unavailable */ }
    };

    const handleSearch = (value: string) => {
        setMobileSearchOpen(false);
        if (value.trim()) {
            navigate(`/search?q=${encodeURIComponent(value.trim())}`);
        }
    };

    const handleLogout = async () => {
        await dispatch(logoutUser());
        message.success(t(ForumLanguageKey.Logout));
        navigate('/');
    };

    return (
        <header className="forum-header">
            <div className="forum-header-inner forum-container">
                <div className="header-left">
                    <Link to="/" className="header-logo">
                        {t(ForumLanguageKey.BrandName)} {t(ForumLanguageKey.NavForum)}
                    </Link>
                </div>

                <div className={`header-center${mobileSearchOpen ? ' is-open' : ''}`}>
                    <button
                        type="button"
                        className="header-search-toggle"
                        aria-label={t(ForumLanguageKey.SearchTitle)}
                        aria-expanded={mobileSearchOpen}
                        onClick={() => setMobileSearchOpen((open) => !open)}
                    >
                        {mobileSearchOpen ? <CloseOutlined /> : <SearchOutlined />}
                    </button>
                    <Input.Search
                        ref={searchRef}
                        placeholder={t(ForumLanguageKey.SearchPlaceholder)}
                        value={searchValue}
                        onChange={(e) => setSearchValue(e.target.value)}
                        onSearch={handleSearch}
                        onBlur={(e) => {
                            const center = e.currentTarget.closest('.header-center');
                            if (!searchValue.trim() && !center?.contains(e.relatedTarget as Node | null)) {
                                setMobileSearchOpen(false);
                            }
                        }}
                        prefix={<SearchOutlined />}
                        className="header-search"
                        allowClear
                    />
                </div>

                <div className="header-right">
                    <button
                        className="header-lang-toggle"
                        onClick={handleToggleLang}
                        title={currentLang === 'zh' ? 'Switch to English' : '切换到中文'}
                    >
                        {currentLang === 'zh' ? 'EN' : '中'}
                    </button>
                    {isLoggedIn ? (
                        <Space size="small">
                            <NotificationBell />
                            <Button
                                type="primary"
                                icon={<EditOutlined />}
                                onClick={() => navigate('/post/new')}
                                className="header-post-btn"
                                aria-label={t(ForumLanguageKey.CreatePost)}
                            >
                                {t(ForumLanguageKey.CreatePost)}
                            </Button>
                            <Dropdown
                                menu={{
                                    items: [
                                        { key: 'profile', icon: <UserOutlined />, label: username },
                                        { type: 'divider' },
                                        { key: 'logout', icon: <LogoutOutlined />, label: t(ForumLanguageKey.Logout), danger: true },
                                    ],
                                    onClick: ({ key }) => {
                                        if (key === 'logout') handleLogout();
                                    },
                                }}
                                trigger={['click']}
                            >
                                <Button
                                    icon={<UserOutlined />}
                                    className="header-user-btn"
                                    aria-label={username || t(ForumLanguageKey.UserInfo)}
                                >
                                    {username}
                                </Button>
                            </Dropdown>
                        </Space>
                    ) : (
                        <Space size="small">
                            <Button
                                onClick={() => navigate('/login')}
                                icon={<LoginOutlined />}
                                aria-label={t(ForumLanguageKey.Login)}
                            >
                                {t(ForumLanguageKey.Login)}
                            </Button>
                        </Space>
                    )}
                </div>
            </div>
        </header>
    );
}
