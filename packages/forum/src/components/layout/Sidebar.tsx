import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Tag } from 'antd';
import { useAppSelector } from '../../store/hooks';
import { useForumI18n, t, ForumLanguageKey } from '../../i18n/useForumI18n';
import { translateTagName } from '../../i18n/index';
import './Sidebar.scss';

export function Sidebar() {
    const { tags, tagsLoading } = useAppSelector((state) => ({
        tags: state.forum.tags.toArray(),
        tagsLoading: state.forum.tagsLoading,
    }));
    const navigate = useNavigate();
    const location = useLocation();
    const { t, currentLang } = useForumI18n();

    const currentTag = location.pathname.startsWith('/tag/')
        ? decodeURIComponent(location.pathname.split('/tag/')[1])
        : null;

    return (
        <aside className="forum-sidebar-inner">
            <div className="sidebar-section">
                <h3 className="sidebar-section-title">{t(ForumLanguageKey.SidebarTags)}</h3>
                <div className="sidebar-tag-list">
                    <div
                        className={`sidebar-tag-item ${!currentTag && location.pathname === '/' ? 'active' : ''}`}
                        onClick={() => navigate('/')}
                    >
                        <span className="sidebar-tag-dot" style={{ background: '#58a6ff' }} />
                        <span>{t(ForumLanguageKey.TagAll)}</span>
                    </div>
                    {!tagsLoading && tags.map((tag) => (
                        <div
                            key={tag._id}
                            className={`sidebar-tag-item ${currentTag === tag.name ? 'active' : ''}`}
                            onClick={() => navigate(`/tag/${encodeURIComponent(tag.name)}`)}
                        >
                            <span
                                className="sidebar-tag-dot"
                                style={{ background: tag.color }}
                            />
                            <span>{translateTagName(tag.name, currentLang)}</span>
                            <span className="sidebar-tag-count">{tag.postCount}</span>
                        </div>
                    ))}
                </div>
            </div>

            <div className="sidebar-section">
                <h3 className="sidebar-section-title">{t(ForumLanguageKey.SidebarInfo)}</h3>
                <div className="sidebar-info">
                    <p>{t(ForumLanguageKey.SidebarDescription)}</p>
                    <p className="sidebar-info-small">
                        {t(ForumLanguageKey.SidebarRule)}
                    </p>
                </div>
            </div>
        </aside>
    );
}
