// bug-files: packages/forum/src/utils/postPriority.ts
/**
 * 纯函数单测：forum 帖子优先级可见性 / 落库值决策。
 * 口径（2026-10-07）：bug 与 建议 两个分区均仅管理员可设。
 * PRIORITY_TAGS = {bug, 建议}
 * 按 jest.config.ts 的 testMatch（**\/*.test.{ts,tsx}）执行。
 */
import { canSetPriority, resolveCreatePriority, resolveEditPriority } from '../../src/utils/postPriority';

describe('postPriority', () => {
    describe('canSetPriority', () => {
        test('bug 分区：管理员 true / 非管理员 false', () => {
            expect(canSetPriority('bug', 'admin')).toBe(true);
            expect(canSetPriority('bug', 'testuser')).toBe(false);
        });

        test('建议分区：管理员 true / 非管理员 false', () => {
            expect(canSetPriority('建议', 'admin')).toBe(true);
            expect(canSetPriority('建议', 'testuser')).toBe(false);
        });

        test('其他分区 / 未选择：false', () => {
            expect(canSetPriority('讨论', 'testuser')).toBe(false);
            expect(canSetPriority('讨论', 'admin')).toBe(false);
            expect(canSetPriority(undefined, 'testuser')).toBe(false);
            expect(canSetPriority(undefined, 'admin')).toBe(false);
        });
    });

    describe('resolveCreatePriority', () => {
        test('非管理员 + bug：即使残留 high 也强制 low', () => {
            expect(resolveCreatePriority('bug', 'testuser', 'high')).toBe('low');
            expect(resolveCreatePriority('bug', 'testuser', 'medium')).toBe('low');
        });

        test('非管理员 + 建议：即使残留 high 也强制 low', () => {
            expect(resolveCreatePriority('建议', 'testuser', 'high')).toBe('low');
            expect(resolveCreatePriority('建议', 'testuser', 'medium')).toBe('low');
        });

        test('管理员 + bug / 建议：保留当前值', () => {
            expect(resolveCreatePriority('bug', 'admin', 'high')).toBe('high');
            expect(resolveCreatePriority('建议', 'admin', 'high')).toBe('high');
            expect(resolveCreatePriority('建议', 'admin', 'medium')).toBe('medium');
        });

        test('其他分区 / 未选择：保留当前值', () => {
            expect(resolveCreatePriority('讨论', 'testuser', 'medium')).toBe('medium');
            expect(resolveCreatePriority(undefined, 'testuser', 'medium')).toBe('medium');
        });
    });

    describe('resolveEditPriority', () => {
        test('非管理员 + 目标 ∈ {bug,建议} 且原帖 ∈ {bug,建议}：保留原值', () => {
            expect(resolveEditPriority('bug', 'testuser', 'high', 'high', 'bug')).toBe('high');
            expect(resolveEditPriority('bug', 'testuser', 'low', 'medium', 'bug')).toBe('medium');
            expect(resolveEditPriority('建议', 'testuser', 'high', 'high', '建议')).toBe('high');
            // 目标 bug、原帖建议：原帖也在集合内 → 保留（管理员设过的值不被抹）
            expect(resolveEditPriority('bug', 'testuser', 'high', 'high', '建议')).toBe('high');
            // 目标建议、原帖 bug：同理保留
            expect(resolveEditPriority('建议', 'testuser', 'low', 'medium', 'bug')).toBe('medium');
        });

        test('非管理员 + 目标 ∈ {bug,建议} 但原帖来自其它分区：回落 low', () => {
            expect(resolveEditPriority('bug', 'testuser', 'high', 'high', '讨论')).toBe('low');
            expect(resolveEditPriority('建议', 'testuser', 'high', 'high', '讨论')).toBe('low');
            expect(resolveEditPriority('建议', 'testuser', 'high', 'high', undefined)).toBe('low');
        });

        test('管理员 + 目标 ∈ {bug,建议}：保留当前值', () => {
            expect(resolveEditPriority('bug', 'admin', 'high', 'low', '建议')).toBe('high');
            expect(resolveEditPriority('建议', 'admin', 'high', 'low', '讨论')).toBe('high');
        });

        test('目标为其它分区：保留当前值', () => {
            expect(resolveEditPriority('讨论', 'testuser', 'high', 'low', '建议')).toBe('high');
            expect(resolveEditPriority(undefined, 'testuser', 'medium', 'low', 'bug')).toBe('medium');
        });
    });
});
