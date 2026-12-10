import React from 'react';
import { Tag } from 'antd';
import type { ForumTag } from '../../types';
import { useForumI18n } from '../../i18n/useForumI18n';
import { translateTagName } from '../../i18n/index';

interface TagBadgeProps {
    tag?: ForumTag | { name: string; color?: string };
    size?: 'small' | 'default';
}

export function TagBadge({ tag, size = 'small' }: TagBadgeProps) {
    const { currentLang } = useForumI18n();
    if (!tag) return null;

    const color = tag.color;
    const name = translateTagName(tag.name, currentLang);

    return (
        <Tag
            color={color}
            style={{
                fontSize: size === 'small' ? 11 : 13,
                padding: size === 'small' ? '0 6px' : '2px 10px',
                borderRadius: 4,
                lineHeight: size === 'small' ? '18px' : '22px',
                border: 'none',
                margin: 0,
            }}
        >
            {name}
        </Tag>
    );
}
