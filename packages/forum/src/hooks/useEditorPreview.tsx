import React, { useState } from 'react';
import { Modal } from 'antd';
import { MarkdownView } from '../components/common/MarkdownView';
import { t, ForumLanguageKey } from '../i18n/useForumI18n';

interface PreviewModalProps {
    content: string;
}

export function useEditorPreview() {
    const [previewOpen, setPreviewOpen] = useState(false);

    const openPreview = () => setPreviewOpen(true);
    const closePreview = () => setPreviewOpen(false);

    const PreviewModal = ({ content }: PreviewModalProps) => {
        const isEmpty = (content || '').trim() === '';
        return (
            <Modal
                title={t(ForumLanguageKey.EditorPreview)}
                open={previewOpen}
                onCancel={closePreview}
                footer={null}
                width={700}
                className="forum-editor-preview-modal"
            >
                <div className="markdown-content">
                    {isEmpty ? <p>{t(ForumLanguageKey.ContentPreviewEmpty)}</p> : <MarkdownView content={content} />}
                </div>
            </Modal>
        );
    };

    return {
        previewOpen,
        openPreview,
        closePreview,
        PreviewModal,
    };
}
