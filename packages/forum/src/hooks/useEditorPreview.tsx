import React, { useState } from 'react';
import { Modal } from 'antd';
import { XMarkdown } from '@ant-design/x-markdown';
import { t, ForumLanguageKey } from '../i18n/useForumI18n';

interface PreviewModalProps {
    content: string;
}

export function useEditorPreview() {
    const [previewOpen, setPreviewOpen] = useState(false);

    const openPreview = () => setPreviewOpen(true);
    const closePreview = () => setPreviewOpen(false);

    const PreviewModal = ({ content }: PreviewModalProps) => {
        // Normalize line breaks for preview (same as submit normalization)
        const normalizedContent = (content || '')
            .replace(/\n/g, '\n\n')
            .replace(/\n{3,}/g, '\n\n');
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
                    <XMarkdown>{normalizedContent || t(ForumLanguageKey.ContentPreviewEmpty)}</XMarkdown>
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
