import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, Spin, Collapse, Input, Checkbox } from 'antd';
import { useAppSelector } from '../store/hooks';
import { useMessage } from '../hooks/useAntdStatic';
import { ForumEditor } from '../components/editor/ForumEditor';
import * as ForumService from '../api/forumService';
import { autoTranslate, getTranslationWarningText } from '../api/translateService';
import { useForumI18n, t, ForumLanguageKey } from '../i18n/useForumI18n';
import { isAdmin } from '../constants';
import { canSetPriority, resolveEditPriority } from '../utils/postPriority';
import type { SuggestionStatus, HelpStatus, QaStatus, PostPriority, BugStatus, DiscussionStatus } from '../types';
import { DISCUSSION_TAG_NAME, resolveDiscussionStatus } from '../utils/discussionStatus';
import './PostEditPage.scss';

export function PostEditPage() {
    const message = useMessage();
    const { currentLang } = useForumI18n();
    const { postId } = useParams<{ postId: string }>();
    const { isLoggedIn, username, loading: authLoading } = useAppSelector((state) => state.auth);
    const tags = useAppSelector((state) => state.forum.tags.toArray());
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [selectedTagId, setSelectedTagId] = useState('');
    const [bugStatus, setBugStatus] = useState<BugStatus>(null);
    const [qaStatus, setQaStatus] = useState<QaStatus>(null);
    const [suggestionStatus, setSuggestionStatus] = useState<SuggestionStatus>(null);
    const [helpStatus, setHelpStatus] = useState<HelpStatus>(null);
    const [discussionStatus, setDiscussionStatus] = useState<DiscussionStatus>('open');
    const [priority, setPriority] = useState<PostPriority>('low');
    const [submitting, setSubmitting] = useState(false);
    const [contentType, setContentType] = useState<'markdown' | 'html'>('markdown');
    const [clearCommentsOnEdit, setClearCommentsOnEdit] = useState(false);
    const [titleEn, setTitleEn] = useState<string | undefined>(undefined);
    const [contentEn, setContentEn] = useState<string | undefined>(undefined);
    const [contentLang, setContentLang] = useState<'zh' | 'en' | undefined>(undefined);

    // B1: 追踪用户是否手动编辑了双语字段（用于判断是否优先使用 state 值）
    const titleEnEdited = useRef(false);
    const contentEnEdited = useRef(false);
    // 记录加载时的 priority，非管理员编辑 bug / 建议 帖时提交不得改动它
    const originalPriorityRef = useRef<PostPriority>('low');
    // 记录加载时的原帖 tag，非管理员把其它分区改成 bug / 建议 时据此回落 low
    const originalTagRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        if (authLoading) return;
        if (!isLoggedIn) {
            navigate('/login');
            return;
        }
        if (!postId) return;

        let cancelled = false; // A4

        // 切换 postId 时复置页面状态，避免旧值残留（loading 需归真，否则新加载期间仍可提交旧值）
        setLoading(true);
        titleEnEdited.current = false;
        contentEnEdited.current = false;
        originalPriorityRef.current = 'low';
        originalTagRef.current = undefined;

        (async () => {
            try {
                const post = await ForumService.getPostById(postId);
                if (cancelled) return;
                if (!post) {
                    message.error(t(ForumLanguageKey.LoadingFailed));
                    navigate('/');
                    return;
                }
                if (post.authorName !== username && !isAdmin(username || '')) {
                    message.error(t(ForumLanguageKey.FailedToLoad));
                    navigate(`/post/${postId}`);
                    return;
                }
                setTitle(post.title);
                setContent(post.content);
                setSelectedTagId(post.tagId);
                setBugStatus(post.bugStatus);
                setQaStatus(post.qaStatus);
                setSuggestionStatus(post.suggestionStatus);
                setHelpStatus(post.helpStatus);
                setDiscussionStatus(resolveDiscussionStatus(post));
                const loadedPriority = (post.priority as PostPriority) || 'low';
                originalPriorityRef.current = loadedPriority;
                originalTagRef.current = post.tagName;
                setPriority(loadedPriority);
                if (post.contentType) setContentType(post.contentType);
                setClearCommentsOnEdit(post.clearCommentsOnEdit || false);
                // 双语字段
                if (post.titleEn !== undefined) setTitleEn(post.titleEn);
                if (post.contentEn !== undefined) setContentEn(post.contentEn);
                if (post.contentLang !== undefined) setContentLang(post.contentLang as 'zh' | 'en');
            } catch (_e) {
                if (cancelled) return;
                console.warn('Failed to load post for edit:', _e);
                message.error(t(ForumLanguageKey.FailedToLoad));
                navigate('/');
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        })();

        return () => { cancelled = true; };
    }, [postId, isLoggedIn, username, navigate]);

    const handleSubmit = async () => {
        if (!title.trim()) {
            message.warning(t(ForumLanguageKey.EditorTitle));
            return;
        }
        if (!selectedTagId) {
            message.warning(t(ForumLanguageKey.Uncategorized));
            return;
        }
        if (!content.trim()) {
            message.warning(t(ForumLanguageKey.EditorContent));
            return;
        }

        // A5: 与 PostNewPage 一致的规范化处理
        const normalizedContent = content.trim()
            .replace(/\n/g, '\n\n')
            .replace(/\n{3,}/g, '\n\n');

        setSubmitting(true);
        try {
            // B3: 自动翻译（detectLanguage 独立于翻译服务）
            const translation = await autoTranslate(title.trim(), normalizedContent).catch(() => undefined);

            // B1: 优先使用手动编辑值，否则使用自动翻译结果
            const deleteFields: string[] = [];
            const resolveEnField = (edited: React.MutableRefObject<boolean>, stateVal: string | undefined, translationVal: string | undefined): string | undefined => {
                if (edited.current) {
                    // 用户手动编辑过 → 使用 state 值（可能是 undefined = 清空）
                    if (stateVal === undefined) {
                        // B2: 用户清空了该字段 → 标记删除
                        return undefined;
                    }
                    return stateVal;
                }
                // 未手动编辑 → 使用翻译结果
                return translationVal;
            };

            const resolvedTitleEn = resolveEnField(titleEnEdited, titleEn, translation?.titleEn);
            const resolvedContentEn = resolveEnField(contentEnEdited, contentEn, translation?.contentEn);

            // B2: 用户手动编辑后清空了字段 → 添加删除标记
            if (titleEnEdited.current && titleEn === undefined) deleteFields.push('titleEn');
            if (contentEnEdited.current && contentEn === undefined) deleteFields.push('contentEn');

            // 没拿到新译文（失败或 no_text）时，变更字段的旧译文必须清理
            const missingTranslation = !translation
                || translation.titleEn === undefined
                || translation.contentEn === undefined;

            await ForumService.updatePost(postId!, {
                title: title.trim(),
                content: normalizedContent,
                tagId: selectedTagId,
                bugStatus,
                qaStatus,
                suggestionStatus,
                helpStatus,
                ...(selectedEditTag?.name === DISCUSSION_TAG_NAME && { discussionStatus }),
                priority: resolveEditPriority(selectedEditTag?.name, username || '', priority, originalPriorityRef.current, originalTagRef.current),
                contentType,
                clearCommentsOnEdit,
                titleEn: resolvedTitleEn,
                contentEn: resolvedContentEn,
                // B3: contentLang 始终传入（B2 修复：跟随内容检测语言，不被 UI 语言覆盖）
                contentLang: translation?.contentLang ?? currentLang,
                ...(deleteFields.length > 0 && { deleteFields }),
            }, username, missingTranslation);
            message.success(t(ForumLanguageKey.SuccessCreated));
            const translationWarning = getTranslationWarningText(translation?.translationError);
            if (translationWarning) message.warning(translationWarning);
            navigate(`/post/${postId}`);
        } catch (_e) {
            console.warn('Failed to update post:', _e);
            message.error(t(ForumLanguageKey.FailedToCreate));
        } finally {
            setSubmitting(false);
        }
    };

    const selectedEditTag = tags.find((t) => t._id === selectedTagId);
    const showBugStatus = selectedEditTag?.name === 'bug';
    const showQaStatus = selectedEditTag?.name === '问答';
    const showSuggestionStatus = selectedEditTag?.name === '建议';
    const showHelpStatus = selectedEditTag?.name === '求助';
    const showDiscussionStatus = selectedEditTag?.name === DISCUSSION_TAG_NAME;
    const showPriority = canSetPriority(selectedEditTag?.name, username || '');

    if (loading) {
        return <div className="loading-spinner"><Spin /></div>;
    }

    return (
        <div className="post-edit-page">
            <h2 className="post-edit-title">{t(ForumLanguageKey.EditPost)}</h2>
            <form>
            <ForumEditor
                title={title}
                content={content}
                tags={tags}
                selectedTagId={selectedTagId}
                username={username || ''}
                bugStatus={bugStatus}
                showBugStatus={showBugStatus}
                qaStatus={qaStatus}
                showQaStatus={showQaStatus}
                suggestionStatus={suggestionStatus}
                showSuggestionStatus={showSuggestionStatus}
                helpStatus={helpStatus}
                showHelpStatus={showHelpStatus}
                discussionStatus={discussionStatus}
                showDiscussionStatus={showDiscussionStatus}
                priority={priority}
                showPriority={showPriority}
                contentType={contentType}
                onContentTypeChange={setContentType}
                onTitleChange={setTitle}
                onContentChange={setContent}
                onTagChange={setSelectedTagId}
                onBugStatusChange={setBugStatus}
                onQaStatusChange={setQaStatus}
                onSuggestionStatusChange={setSuggestionStatus}
                onHelpStatusChange={setHelpStatus}
                onDiscussionStatusChange={setDiscussionStatus}
                onPriorityChange={setPriority}
            />

            <div className="post-edit-translation" style={{ marginTop: 16 }}>
                <Collapse
                    items={[{
                        key: 'translation',
                        label: 'English Translation',
                        children: (
                            <div>
                                <div style={{ marginBottom: 12 }}>
                                    <label style={{ display: 'block', marginBottom: 4, fontSize: 12, color: '#888' }}>Title (EN)</label>
                                    <Input
                                        value={titleEn || ''}
                                        onChange={e => {
                                            titleEnEdited.current = true; // B1: 标记手动编辑
                                            setTitleEn(e.target.value || undefined);
                                        }}
                                        placeholder="English title"
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', marginBottom: 4, fontSize: 12, color: '#888' }}>Content (EN)</label>
                                    <Input.TextArea
                                        value={contentEn || ''}
                                        onChange={e => {
                                            contentEnEdited.current = true; // B1: 标记手动编辑
                                            setContentEn(e.target.value || undefined);
                                        }}
                                        placeholder="English content"
                                        rows={4}
                                    />
                                </div>
                            </div>
                        ),
                    }]}
                />
            </div>

            <div className="post-edit-actions">
                {isAdmin(username || '') && (
                    <div className="post-edit-clear-comments">
                        <Checkbox
                            checked={clearCommentsOnEdit}
                            onChange={(e) => setClearCommentsOnEdit(e.target.checked)}
                        >
                            {t(ForumLanguageKey.ClearCommentsOnEdit)}
                        </Checkbox>
                    </div>
                )}
                <Button onClick={() => navigate(`/post/${postId}`)}>{t(ForumLanguageKey.Cancel)}</Button>
                <Button
                    type="primary"
                    onClick={handleSubmit}
                    loading={submitting}
                    disabled={!title.trim() || !selectedTagId || !content.trim()}
                >
                    {t(ForumLanguageKey.Save)}
                </Button>
            </div>
            </form>
        </div>
    );
}
