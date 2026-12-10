import type { ForumPost, DiscussionStatus } from '../types';

/** 讨论分区 tag 名（与 PRESET_TAGS 中的中文字面量一致） */
export const DISCUSSION_TAG_NAME = '讨论';

/** 读取归一：字段缺失 / null / 脏值一律视为开放中 */
export function resolveDiscussionStatus(
    post: Pick<ForumPost, 'discussionStatus'>,
): DiscussionStatus {
    return post.discussionStatus === 'closed' ? 'closed' : 'open';
}
