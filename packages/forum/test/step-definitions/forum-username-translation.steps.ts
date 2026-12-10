import { defineFeature, loadFeature } from 'jest-cucumber';
import * as forumService from '../../src/api/forumService';
import * as translateService from '../../src/api/translateService';
import { getTranslatedUsername, translatedNameCache } from '../../src/utils/userDisplay';
import { getAdminDisplayName } from '../../src/constants';

// ============================================================
// Mock cloudbase — provide mock DB + translate via callFunction
// ============================================================
const mockCallFunction = jest.fn();
const mockCollection = {
    where: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    get: jest.fn().mockResolvedValue({ data: [] }),
    add: jest.fn().mockResolvedValue({ id: 'testUserId' }),
};

jest.mock('../../src/api/cloudbase', () => ({
    getApp: jest.fn(() => ({ callFunction: mockCallFunction })),
    ensureDB: jest.fn(() => ({
        collection: jest.fn(() => mockCollection),
    })),
    getCurrentUID: jest.fn().mockResolvedValue('test-uid'),
    ensureCollection: jest.fn(),
}));

// ============================================================
// Mock translateService — control detectLanguage / translateText
// ============================================================
jest.mock('../../src/api/translateService', () => ({
    detectLanguage: jest.fn(),
    translateText: jest.fn(),
}));

const feature = loadFeature('test/features/forum-username-translation.feature');

/** Helpers */
function mockDetectLanguage(returnLang: 'zh' | 'en') {
    (translateService.detectLanguage as jest.Mock).mockReturnValue(returnLang);
}

function mockTranslateText(enName: string) {
    (translateService.translateText as jest.Mock).mockResolvedValue(enName);
}

function mockTranslateFailure() {
    (translateService.translateText as jest.Mock).mockRejectedValue(
        new Error('Translation service unavailable')
    );
}

beforeEach(() => {
    translatedNameCache.clear();
    // Reset collection mocks to defaults
    mockCollection.get.mockResolvedValue({ data: [] });
    jest.clearAllMocks();
});

defineFeature(feature, (test) => {
    // ====================================================================
    // Scenario 1: 管理员用户显示双语名称
    // ====================================================================
    test('管理员用户显示双语名称', ({ given, when, then }) => {
        let result = '';

        given('当前语言为 zh', () => { /* no-op */ });
        when('显示 admin 用户', async () => {
            result = await getTranslatedUsername('admin', 'zh');
        });
        then(/^显示为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });

        given('当前语言为 en', () => { /* no-op */ });
        when('显示 admin 用户', async () => {
            result = await getTranslatedUsername('admin', 'en');
        });
        then(/^显示为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });
    });

    // ====================================================================
    // Scenario 2: 用户注册时自动创建 forum_user 记录
    // ====================================================================
    test('用户注册时自动创建 forum_user 记录', ({ given, when, then, and }) => {
        let createdUser: any;

        given(/^用户注册 username = "([^"]+)"$/, (name: string) => {
            mockDetectLanguage('zh');
            mockTranslateText('TestPlayer');
        });

        when('注册成功', async () => {
            createdUser = await forumService.createForumUser('TestPlayer');
        });

        then(/^forum_user 集合中存在 username 为 "([^"]+)" 的文档$/, (expected: string) => {
            expect(createdUser).toBeTruthy();
            expect(createdUser.username).toBe(expected);
        });

        and('translatedName 字段包含 zh 翻译', () => {
            expect(createdUser.translatedName).toBeTruthy();
            expect(createdUser.translatedName.zh).toBe('TestPlayer');
        });

        and('translatedName 字段包含 en 翻译', () => {
            expect(createdUser.translatedName).toBeTruthy();
            expect(createdUser.translatedName.en).toBe('TestPlayer');
        });
    });

    // ====================================================================
    // Scenario 3: 注册时自动翻译用户名
    // ====================================================================
    test('注册时自动翻译用户名', ({ given, when, then, and }) => {
        let createdUser: any;

        given(/^用户注册 username = "([^"]+)"$/, (name: string) => {
            mockDetectLanguage('zh');
            mockTranslateText('Xiao Ming');
        });

        when('注册成功并创建 forum_user', async () => {
            createdUser = await forumService.createForumUser('小明');
        });

        then(/^forum_user.translatedName.zh 为 "([^"]+)"$/, (expected: string) => {
            expect(createdUser.translatedName.zh).toBe(expected);
        });

        and(/^forum_user.translatedName.en 为 "([^"]+)"（假定翻译结果）$/, (expected: string) => {
            expect(createdUser.translatedName.en).toBe(expected);
        });
    });

    // ====================================================================
    // Scenario 4: 翻译失败不阻塞用户注册
    // ====================================================================
    test('翻译失败不阻塞用户注册', ({ given, when, then, and }) => {
        let createdUser: any;

        given('翻译服务不可用', () => {
            mockDetectLanguage('zh');
            mockTranslateFailure();
        });

        when(/^用户注册 username = "([^"]+)"$/, async (name: string) => {
            createdUser = await forumService.createForumUser(name);
        });

        then('注册仍成功', () => {
            expect(createdUser).toBeTruthy();
            expect(createdUser.username).toBe('TestPlayer');
        });

        and('forum_user.translatedName 为 undefined', () => {
            expect(createdUser.translatedName).toBeUndefined();
        });
    });

    // ====================================================================
    // Scenario 5: 帖子列表
    // ====================================================================
    test('帖子列表中用户名显示翻译版本', ({ given, and, when, then }) => {
        let result = '';

        given('当前语言为 en', () => { /* no-op */ });
        and(/^post.authorName = "([^"]+)"$/, () => { /* no-op */ });
        and(/^forum_user\("([^"]+)"\)\.translatedName\.en = "([^"]+)"$/, (name: string, enName: string) => {
            jest.spyOn(forumService, 'getForumUser').mockResolvedValue({
                username: name,
                translatedName: { zh: name, en: enName },
            } as any);
        });
        when('显示帖子列表', async () => {
            result = await getTranslatedUsername('小明', 'en');
        });
        then(/^PostCard 作者名显示为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });
    });

    // ====================================================================
    // Scenario 6: 帖子详情页
    // ====================================================================
    test('帖子详情页作者名显示翻译版本', ({ given, and, when, then }) => {
        let result = '';

        given('当前语言为 en', () => { /* no-op */ });
        and(/^post.authorName = "([^"]+)"$/, () => { /* no-op */ });
        and(/^forum_user\("([^"]+)"\)\.translatedName\.en = "([^"]+)"$/, (name: string, enName: string) => {
            jest.spyOn(forumService, 'getForumUser').mockResolvedValue({
                username: name,
                translatedName: { zh: name, en: enName },
            } as any);
        });
        when('显示帖子详情', async () => {
            result = await getTranslatedUsername('小明', 'en');
        });
        then(/^作者名显示为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });
    });

    // ====================================================================
    // Scenario 7: 评论
    // ====================================================================
    test('评论作者名显示翻译版本', ({ given, and, when, then }) => {
        let result = '';

        given('当前语言为 en', () => { /* no-op */ });
        and(/^comment.authorName = "([^"]+)"$/, () => { /* no-op */ });
        and(/^forum_user\("([^"]+)"\)\.translatedName\.en = "([^"]+)"$/, (name: string, enName: string) => {
            jest.spyOn(forumService, 'getForumUser').mockResolvedValue({
                username: name,
                translatedName: { zh: name, en: enName },
            } as any);
        });
        when('显示评论', async () => {
            result = await getTranslatedUsername('小红', 'en');
        });
        then(/^评论作者名显示为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });
    });

    // ====================================================================
    // Scenario 8: 通知
    // ====================================================================
    test('通知中用户名显示翻译版本', ({ given, and, when, then }) => {
        let result = '';

        given('当前语言为 en', () => { /* no-op */ });
        and(/^notification.sourceUsername = "([^"]+)"$/, () => { /* no-op */ });
        and(/^forum_user\("([^"]+)"\)\.translatedName\.en = "([^"]+)"$/, (name: string, enName: string) => {
            jest.spyOn(forumService, 'getForumUser').mockResolvedValue({
                username: name,
                translatedName: { zh: name, en: enName },
            } as any);
        });
        when('显示通知', async () => {
            result = await getTranslatedUsername('小明', 'en');
        });
        then(/^sourceUsername 显示为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });
    });

    // ====================================================================
    // Scenario 9: 用户页面
    // ====================================================================
    test('用户页面显示翻译后的用户名', ({ given, and, when, then }) => {
        let result = '';

        given('当前语言为 en', () => { /* no-op */ });
        and(/^userId = "([^"]+)"$/, () => { /* no-op */ });
        and(/^forum_user\("([^"]+)"\)\.translatedName\.en = "([^"]+)"$/, (name: string, enName: string) => {
            jest.spyOn(forumService, 'getForumUser').mockResolvedValue({
                username: name,
                translatedName: { zh: name, en: enName },
            } as any);
        });
        when('显示用户页面', async () => {
            result = await getTranslatedUsername('小明', 'en');
        });
        then(/^displayName 显示为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });
    });

    // ====================================================================
    // Scenario 10: 缓存命中不回源
    // ====================================================================
    test('缓存命中不回源', ({ given, when, then, and }) => {
        let result = '';
        let getForumUserSpy: jest.SpyInstance;

        given(/^translatedNameCache 已缓存 "([^"]+)" 的中英文翻译$/, (username: string) => {
            translatedNameCache.set(username, { zh: '小明', en: 'Xiao Ming' });
        });

        when(/^获取 "([^"]+)" 的翻译$/, async (username: string) => {
            getForumUserSpy = jest.spyOn(forumService, 'getForumUser').mockResolvedValue(null);
            result = await getTranslatedUsername(username, 'en');
        });

        then('不调用 getForumUser API', () => {
            expect(getForumUserSpy).not.toHaveBeenCalled();
        });

        and(/^返回缓存的翻译版本$/, () => {
            expect(result).toBe('Xiao Ming');
        });
    });

    // ====================================================================
    // Scenario 11: 回退到原生用户名
    // ====================================================================
    test('回退到原生用户名', ({ given, and, when, then }) => {
        let result = '';

        given('当前语言为 en', () => { /* no-op */ });
        and(/^forum_user\("([^"]+)"\)\.translatedName 不存在$/, (name: string) => {
            jest.spyOn(forumService, 'getForumUser').mockResolvedValue({
                username: name
            } as any);
        });
        when(/^显示 "([^"]+)"$/, async (name: string) => {
            result = await getTranslatedUsername(name, 'en');
        });
        then(/^显示为 "([^"]+)"$/, (expected: string) => {
            expect(result).toBe(expected);
        });
    });

    // ====================================================================
    // Scenario 12: 并发请求去重
    // ====================================================================
    test('并发请求去重', ({ given, when, then, and }) => {
        let results: string[];
        let getForumUserSpy: jest.SpyInstance;

        given(/^forum_user\("([^"]+)"\)\.translatedName\.en = "([^"]+)"$/, (name: string, enName: string) => {
            getForumUserSpy = jest.spyOn(forumService, 'getForumUser');
            getForumUserSpy.mockImplementation(async (username: string) => {
                return {
                    username: username,
                    translatedName: { zh: name, en: enName },
                } as any;
            });
        });

        when(/^两个组件同时获取 "([^"]+)" 的翻译$/, async (username: string) => {
            const [r1, r2] = await Promise.all([
                getTranslatedUsername(username, 'en'),
                getTranslatedUsername(username, 'en'),
            ]);
            results = [r1, r2];
        });

        then('getForumUser 只被调用一次', () => {
            expect(getForumUserSpy).toHaveBeenCalledTimes(1);
        });

        and(/^两个请求都返回 "([^"]+)"$/, (expected: string) => {
            expect(results[0]).toBe(expected);
            expect(results[1]).toBe(expected);
        });
    });
});
