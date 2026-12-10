import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from 'antd';
import { BellOutlined } from '@ant-design/icons';
import { useAppSelector, useAppDispatch } from '../../store/hooks';
import { fetchUnreadCount } from '../../store/notificationSlice';
import { NotificationDrawer } from './NotificationDrawer';
import './NotificationBell.scss';

const POLL_INTERVAL = 30000; // 30 seconds

export function NotificationBell() {
    const dispatch = useAppDispatch();
    const { unreadCount } = useAppSelector((state) => state.notifications);
    const { isLoggedIn, username } = useAppSelector((state) => state.auth);
    const [drawerOpen, setDrawerOpen] = useState(false);

    const pollUnread = useCallback(() => {
        if (isLoggedIn && username) {
            dispatch(fetchUnreadCount(username));
        }
    }, [dispatch, isLoggedIn, username]);

    // Initial fetch and polling
    useEffect(() => {
        if (!isLoggedIn || !username) return;
        pollUnread();
        const interval = setInterval(pollUnread, POLL_INTERVAL);
        return () => clearInterval(interval);
    }, [pollUnread, isLoggedIn, username]);

    // Re-fetch when drawer closes
    const handleDrawerClose = useCallback(() => {
        setDrawerOpen(false);
        pollUnread();
    }, [pollUnread]);

    if (!isLoggedIn) return null;

    return (
        <>
            <Badge
                count={unreadCount ?? 0}
                size="small"
                overflowCount={99}
                className="notification-bell-badge"
                onClick={() => setDrawerOpen(true)}
            >
                <BellOutlined className="notification-bell-icon" />
            </Badge>
            <NotificationDrawer
                open={drawerOpen}
                onClose={handleDrawerClose}
            />
        </>
    );
}
