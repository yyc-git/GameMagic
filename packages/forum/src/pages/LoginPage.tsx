import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Input, Button, Card } from 'antd';
import { UserOutlined, LockOutlined } from '@ant-design/icons';
import { useAppDispatch } from '../store/hooks';
import { loginUser } from '../store/authSlice';
import { useMessage } from '../hooks/useAntdStatic';
import { useForumI18n, t, ForumLanguageKey } from '../i18n/useForumI18n';
import './LoginPage.scss';

export function LoginPage() {
    useForumI18n();
    const message = useMessage();
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);

    const handleLogin = async () => {
        if (!username.trim()) {
            message.warning(t(ForumLanguageKey.Author));
            return;
        }
        setLoading(true);
        try {
            await dispatch(loginUser({ username: username.trim(), password })).unwrap();
            message.success(t(ForumLanguageKey.Login));
            navigate('/');
        } catch (err) {
            message.error((err as string) || t(ForumLanguageKey.FailedToLoad));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="auth-page">
            <Card className="auth-card">
                <div className="auth-logo">{t(ForumLanguageKey.BrandName)} {t(ForumLanguageKey.NavForum)}</div>
                <h2 className="auth-title">{t(ForumLanguageKey.Login)}</h2>
                <div className="auth-hint">{t(ForumLanguageKey.LoginHint)}</div>
                <div className="auth-form">
                    <Input
                        prefix={<UserOutlined />}
                        placeholder={t(ForumLanguageKey.Author)}
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        onPressEnter={handleLogin}
                        size="large"
                        className="auth-input"
                    />
                    <Input.Password
                        prefix={<LockOutlined />}
                        placeholder={t(ForumLanguageKey.Password)}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onPressEnter={handleLogin}
                        size="large"
                        className="auth-input"
                    />
                    <Button
                        type="primary"
                        block
                        size="large"
                        onClick={handleLogin}
                        loading={loading}
                    >
                        {t(ForumLanguageKey.Login)}
                    </Button>
                    <div className="auth-footer">
                        <Link to="/">{t(ForumLanguageKey.Back)}</Link>
                    </div>
                </div>
            </Card>
        </div>
    );
}
