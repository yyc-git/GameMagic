/**
 * Delta Spec：论坛回复 markdown 引用(>)渲染（最小场景，兄弟提速指令简化）
 *
 * 运行：cd packages/forum && npx jest --config jest.cucumber.json --no-cache
 */
import React from 'react';
import { act, cleanup } from '@testing-library/react';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { renderWithProviders } from '../../helpers/renderWithProviders';
import { CommentItem } from '../../../src/components/comment/CommentItem';
import type { ForumComment } from '../../../src/types';

jest.mock('../../../src/api/forumService', () => ({
    getForumUser: jest.fn(() => Promise.resolve(null)),
    withTimeout: jest.fn((promise: Promise<unknown>) => promise),
    createForumUser: jest.fn(() => Promise.resolve(null)),
}));

const feature = loadFeature('test/integration/forum-reply-blockquote/forum-reply-blockquote.feature');

function toRealNewlines(raw: string): string {
    return raw.replace(/\\n/g, '\n');
}

async function renderComment(content: string): Promise<HTMLElement> {
    const comment: ForumComment = {
        _id: 'comment-1',
        postId: 'post-1',
        authorId: 'author-1',
        authorName: 'tester',
        content,
        contentType: 'markdown',
        parentId: null,
        replyToUserId: null,
        replyToUserName: null,
        createdAt: 1727000000000,
    };
    let rendered: { container: HTMLElement } | undefined;
    await act(async () => {
        rendered = renderWithProviders(
            React.createElement(CommentItem, {
                comment,
                onReply: jest.fn(),
                onDelete: jest.fn(),
            })
        );
    });
    await act(async () => {
        await Promise.resolve();
    });
    if (!rendered) {
        throw new Error('CommentItem rendered no output');
    }
    return rendered.container;
}

defineFeature(feature, (test) => {
    beforeEach(() => {
        jest.clearAllMocks();
        cleanup();
    });

    test('Reply with quote line blank line and paragraph renders blockquote without ">" residue', ({ given, when, then, and }) => {
        let commentContent = '';
        let container: HTMLElement;

        given(/^a markdown comment with content "([^"]+)"$/, (raw) => {
            commentContent = toRealNewlines(raw);
        });

        when(/^the comment is rendered in the comment list$/, async () => {
            container = await renderComment(commentContent);
        });

        then(/^the comment content container has class list "([^"]+)"$/, (expectedClasses) => {
            const el = container.querySelector('.comment-content');
            expect(el).not.toBeNull();
            expect(el!.className.split(/\s+/).filter(Boolean).sort())
                .toEqual(expectedClasses.split(' ').sort());
        });

        and(/^the comment content contains exactly (\d+) blockquote elements? with tag "(\w+)"$/, (count, tag) => {
            const quotes = Array.from(container.querySelectorAll('.comment-content blockquote'));
            expect(quotes).toHaveLength(Number(count));
            quotes.forEach((quote) => {
                expect(quote.tagName).toBe(tag);
            });
        });

        and(/^the blockquote text equals "([^"]+)"$/, (expectedText) => {
            const quote = container.querySelector('.comment-content blockquote');
            expect(quote!.textContent?.trim()).toBe(expectedText);
        });

        and(/^the paragraphs outside blockquote equal "([^"]+)"$/, (first) => {
            const paragraphs = Array.from(container.querySelectorAll('.comment-content p'))
                .filter((p) => !p.closest('blockquote'))
                .map((p) => (p.textContent || '').trim());
            expect(paragraphs).toEqual([first]);
        });

        and(/^the comment content text does not contain "([^"]*)"$/, (forbidden) => {
            const el = container.querySelector('.comment-content');
            expect(el!.textContent || '').not.toContain(forbidden);
        });
    });
});
