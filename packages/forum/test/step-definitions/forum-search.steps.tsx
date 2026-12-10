import { defineFeature, loadFeature } from 'jest-cucumber';

const mockCallFunction = jest.fn();

jest.mock('../../src/api/cloudbase', () => ({
    ensureDB: jest.fn().mockResolvedValue({}),
    getApp: jest.fn(() => ({ callFunction: mockCallFunction })),
    getCurrentUID: jest.fn().mockResolvedValue('test-uid'),
}));

import { searchPosts } from '../../src/api/searchService';

const feature = loadFeature('test/features/forum-search.feature');

defineFeature(feature, (test) => {
    test('搜索云函数不可用时搜索抛错', ({ given, when, then }) => {
        let caught: Error | null = null;

        given('搜索云函数不可用', () => {
            mockCallFunction.mockRejectedValue(new Error('cloud function gm-forum-search not found'));
        });

        when(/^用户搜索 "([^"]+)"$/, async (keyword: string) => {
            try {
                await searchPosts(keyword);
            } catch (error) {
                caught = error as Error;
            }
        });

        then(/^搜索调用抛出错误且错误信息包含 "([^"]+)"$/, (expected: string) => {
            expect(caught).not.toBeNull();
            expect(caught!.message).toContain(expected);
        });
    });
});
