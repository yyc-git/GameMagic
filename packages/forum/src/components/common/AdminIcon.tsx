import React from 'react';
import { CrownOutlined } from '@ant-design/icons';
import { ADMIN_USERNAME } from '../../constants';

interface AdminIconProps {
    username: string;
}

/** 管理员图标组件 — 带动态动画 */
export function AdminIcon({ username }: AdminIconProps) {
    if (username === ADMIN_USERNAME) {
        return (
            <span className="admin-icon admin-icon-crown">
                <CrownOutlined />
            </span>
        );
    }
    return null;
}
