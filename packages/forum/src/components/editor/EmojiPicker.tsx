import React, { useState } from 'react';
import { Popover, Button } from 'antd';
import { SmileOutlined } from '@ant-design/icons';
import { useForumI18n, t, ForumLanguageKey } from '../../i18n/useForumI18n';

interface EmojiPickerProps {
    onEmojiSelect: (emoji: string) => void;
}

const EMOJI_GROUPS: { label: string; items: string[] }[] = [
    {
        label: '笑脸',
        items: ['😀', '😃', '😄', '😁', '😅', '😂', '🤣', '😊', '😇', '🙂', '😉', '😌', '😍', '🥰', '😘', '😗', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🫣', '🤫', '🤔', '🤐', '😑', '😶', '😏', '😒', '🙄', '😬', '😮', '😲', '😳', '🥵', '🥶', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩', '😤', '😡', '😠', '🤬', '😈', '👿', '💀', '☠️'],
    },
    {
        label: '手势',
        items: ['👋', '🤚', '🖐️', '✋', '🖖', '🫱', '🫲', '👌', '✌️', '🤞', '🫰', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '🫶', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦵', '🦶', '👂', '👃', '🧠', '🫀', '👀', '👁️', '👅', '👄'],
    },
    {
        label: '物品',
        items: ['💎', '👑', '💍', '🪙', '💰', '💵', '💴', '💶', '💷', '🪪', '🔑', '🗝️', '🔧', '🔨', '⚒️', '🛠️', '⛏️', '🔩', '⚙️', '🧰', '🔫', '💣', '🔪', '🗡️', '⚔️', '🛡️', '🏹', '🧲', '🧪', '🔬', '🔭', '📡', '💉', '🩸', '💊', '🩹', '🩺', '📱', '💻', '⌨️', '🖥️', '🖨️', '💾', '💿', '📀', '📷', '📸', '🎥', '📹', '🖼️', '🎨'],
    },
    {
        label: '游戏',
        items: ['🎮', '🕹️', '🎯', '🎲', '♟️', '🀄', '🎴', '🃏', '🎪', '🎭', '🎨', '🎬', '🎤', '🎧', '🎼', '🎹', '🥁', '🎷', '🎸', '🎺', '🎻', '🏆', '🥇', '🥈', '🥉', '🏅', '🎖️', '🎗️', '🏀', '🏈', '⚾️', '🎾', '🏐', '🏉', '🎱', '🏓', '🏸', '🥊', '🥋', '⛳', '🎣', '🤿', '🎽', '🛹', '🛼', '⛸️'],
    },
    {
        label: '箭头',
        items: ['⬆️', '⬇️', '⬅️', '➡️', '↗️', '↘️', '↙️', '↖️', '↕️', '↔️', '🔄', '◀️', '▶️', '🔼', '🔽', '⏪', '⏩', '⏫', '⏬', '⏸️', '⏹️', '⏺️', '⏭️', '⏮️', '⏯️', '🔃', '🆕', '🆙', '🆒', '🆓', '🆖', '🆗', '🆘', '🆔', '🆚', '🔀', '🔁', '🔂'],
    },
    {
        label: '符号',
        items: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '♥️', '💌', '💢', '💥', '💫', '💦', '💨', '🕳️', '💬', '🗯️', '💤', '💯', '🔥', '⭐', '🌟', '✨', '💡', '🔦', '🏳️', '🏴', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🟤', '🔶', '🔷', '🔔', '🔕', '📣', '📢', '🔊', '🔇', '🔕', '🛑', '🚫', '⚠️', '♻️'],
    },
];

export function EmojiPicker({ onEmojiSelect }: EmojiPickerProps) {
    useForumI18n();
    const [open, setOpen] = useState(false);

    const handleEmojiClick = (emoji: string) => {
        onEmojiSelect(emoji);
        setOpen(false);
    };

    const emojiContent = (
        <div style={{ width: 300, maxHeight: 300, overflowY: 'auto' }}>
            {EMOJI_GROUPS.map((group) => (
                <div key={group.label} style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: 11, color: '#888', marginBottom: 4 }}>{group.label}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
                        {group.items.map((emoji) => (
                            <span
                                key={emoji}
                                onClick={() => handleEmojiClick(emoji)}
                                style={{
                                    cursor: 'pointer',
                                    fontSize: 20,
                                    lineHeight: '28px',
                                    width: 28,
                                    textAlign: 'center',
                                    borderRadius: 4,
                                }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = '#f0f0f0')}
                                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                            >
                                {emoji}
                            </span>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );

    return (
        <Popover
            content={emojiContent}
            title={t(ForumLanguageKey.EditorEmoji)}
            trigger="click"
            placement="bottom"
            open={open}
            onOpenChange={setOpen}
        >
            <Button icon={<SmileOutlined />} size="small">
                😊
            </Button>
        </Popover>
    );
}
