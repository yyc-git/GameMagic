import React from 'react';
import { XMarkdown } from '@ant-design/x-markdown';
import { repairTranslatedMarkdown } from '../../utils/bilingual';

const MARKDOWN_CONFIG = { gfm: true, breaks: true };

export function MarkdownView({ content }: { content: string }) {
    return <XMarkdown config={MARKDOWN_CONFIG}>{repairTranslatedMarkdown(content)}</XMarkdown>;
}
