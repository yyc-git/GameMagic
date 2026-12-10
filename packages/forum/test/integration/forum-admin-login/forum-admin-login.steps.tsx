// test-change: 去掉 ensureAdminUser mock，改为注入 fake DB 验证首登真实 upsert role=admin，并补 Header/authSlice 无注册入口断言
import React from 'react';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { configureStore } from '@reduxjs/toolkit';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { List } from 'immutable';
import { pbkdf2Sync, webcrypto } from 'node:crypto';
import { TextEncoder, TextDecoder } from 'node:util';

// ---- localforage 内存实现（每个 createInstance 共享同一个 Map，便于断言持久态） ----
jest.mock('localforage', () => {
    const g = globalThis as unknown as { __GM_LF_MEM__?: Map<string, unknown> };
    g.__GM_LF_MEM__ = g.__GM_LF_MEM__ || new Map<string, unknown>();
    const mem = g.__GM_LF_MEM__;
    return {
        createInstance: () => ({
            getItem: async (key: string) => (mem.has(key) ? mem.get(key) : null),
            setItem: async (key: string, value: unknown) => { mem.set(key, value); },
            removeItem: async (key: string) => { mem.delete(key); },
        }),
    };
});

// ---- 重量级 ESM 依赖：只渲染登录/路由，无需真实 Markdown 渲染器 ----
jest.mock('@ant-design/x-markdown', () => ({
    XMarkdown: () => null,
}));

// ---- forumService：App 挂载只需 getAllTags；ensureAdminUser 必须走真实现（D10） ----
jest.mock('../../../src/api/forumService', () => {
    const actual = jest.requireActual('../../../src/api/forumService');
    return {
        ...actual,
        getAllTags: jest.fn().mockResolvedValue([]),
    };
});

import authReducer, { loginUser, localforageStore } from '../../../src/store/authSlice';
import * as authSliceModule from '../../../src/store/authSlice';
import App from '../../../src/App';
import { Header } from '../../../src/components/layout/Header';
import { renderWithProviders } from '../../helpers/renderWithProviders';
import { setLanguage } from '../../../src/i18n/useForumI18n';
import { COLLECTION_NAMES } from '../../../src/types';
import { __setDBForTest } from '../../../src/api/cloudbase';

const feature = loadFeature('test/integration/forum-admin-login/forum-admin-login.feature');

const TEST_PASSWORD = process.env.GM_ADMIN_TEST_PASSWORD || 'gm-admin-test-password';
const ITERATIONS = 210000;
const SALT_HEX = '00112233445566778899aabbccddeeff';
const HASH_HEX = pbkdf2Sync(
    TEST_PASSWORD,
    Buffer.from(SALT_HEX, 'hex'),
    ITERATIONS,
    32,
    'sha256',
).toString('hex');

// ---- 测试注入的内存 fake DB（不连真 CloudBase，不写任何非 _local 集合） ----
interface FakeRow { _id: string; [key: string]: unknown }
const fakeStores: Record<string, FakeRow[]> = {};
let fakeIdCounter = 1;

function matchesRow(row: FakeRow, filter: Record<string, unknown>): boolean {
    return Object.entries(filter).every(([key, value]) => row[key] === value);
}

function makeFakeQuery(collectionName: string, filters: Record<string, unknown>[]) {
    const self = {
        orderBy: () => self,
        skip: () => self,
        limit: () => self,
        get: () => {
            let rows = [...(fakeStores[collectionName] || [])];
            for (const filter of filters) rows = rows.filter((row) => matchesRow(row, filter));
            return Promise.resolve({ data: rows });
        },
        count: () => {
            let rows = [...(fakeStores[collectionName] || [])];
            for (const filter of filters) rows = rows.filter((row) => matchesRow(row, filter));
            return Promise.resolve({ total: rows.length });
        },
    };
    return self;
}

const fakeDB = {
    command: {
        inc: (n: number) => ({ __inc: n }),
    },
    collection: (name: string) => {
        const rows = (fakeStores[name] = fakeStores[name] || []);
        return {
            add: (data: Record<string, unknown>) => {
                const _id = String(fakeIdCounter++);
                rows.push({ ...data, _id });
                return Promise.resolve({ id: _id });
            },
            doc: (id: string) => ({
                get: () => Promise.resolve({ data: rows.find((row) => row._id === id) || null }),
                update: (data: Record<string, unknown>) => {
                    const row = rows.find((item) => item._id === id);
                    if (row) Object.assign(row, data);
                    return Promise.resolve();
                },
                remove: () => {
                    const idx = rows.findIndex((item) => item._id === id);
                    if (idx !== -1) rows.splice(idx, 1);
                    return Promise.resolve();
                },
            }),
            where: (filter: Record<string, unknown>) => makeFakeQuery(name, [filter]),
        };
    },
};

function resetFakeDB(): void {
    Object.keys(fakeStores).forEach((key) => delete fakeStores[key]);
    fakeIdCounter = 1;
}

beforeAll(() => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.__GM_ADMIN_SALT__ = SALT_HEX;
    g.__GM_ADMIN_HASH__ = HASH_HEX;
    g.__GM_ADMIN_ITER__ = ITERATIONS;
    // jsdom 自带 crypto.getRandomValues 但没有 subtle；补 Node WebCrypto
    if (!globalThis.crypto || !globalThis.crypto.subtle) {
        Object.defineProperty(globalThis, 'crypto', {
            value: webcrypto,
            configurable: true,
            writable: true,
        });
    }
    if (typeof (globalThis as { TextEncoder?: unknown }).TextEncoder === 'undefined') {
        Object.defineProperty(globalThis, 'TextEncoder', { value: TextEncoder, configurable: true, writable: true });
    }
    if (typeof (globalThis as { TextDecoder?: unknown }).TextDecoder === 'undefined') {
        Object.defineProperty(globalThis, 'TextDecoder', { value: TextDecoder, configurable: true, writable: true });
    }
    __setDBForTest(fakeDB);
});

beforeEach(() => {
    const g = globalThis as unknown as { __GM_LF_MEM__?: Map<string, unknown> };
    g.__GM_LF_MEM__?.clear();
    window.localStorage.clear();
    window.location.hash = '#/';
    resetFakeDB();
});

afterEach(() => {
    cleanup();
});

function makeStore() {
    return configureStore({ reducer: { auth: authReducer } });
}

function resolvePassword(token: string): string {
    return token === '该口令' ? TEST_PASSWORD : token.replace(/^"|"$/g, '');
}

defineFeature(feature, (test) => {
    test('admin 使用正确口令登录成功', ({ given, when, then, and }) => {
        let store: ReturnType<typeof makeStore>;

        given('构建期已注入 admin 的 salt/hash/iterations（测试用固定值）', () => {
            // beforeAll 已注入
        });

        and('测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值', () => {
            store = makeStore();
        });

        when(/^派发 loginUser \{username:"([^"]+)", password:(.+)\}$/, async (username: string, token: string) => {
            await store.dispatch(loginUser({ username, password: resolvePassword(token) }));
        });

        then('auth.isLoggedIn 应为 true', () => {
            expect(store.getState().auth.isLoggedIn).toBe(true);
        });

        and(/^auth\.username 应为 "([^"]+)"$/, (expected: string) => {
            expect(store.getState().auth.username).toBe(expected);
        });

        and(/^localforage 的 ForumLoginedUserName 应为 "([^"]+)"$/, async (expected: string) => {
            await expect(localforageStore.getItem('ForumLoginedUserName')).resolves.toBe(expected);
        });

        and(/^gm_forum_users_local 中应存在 username "([^"]+)" 且 role "([^"]+)"$/, (username: string, role: string) => {
            const users = fakeStores[COLLECTION_NAMES.forum_users] || [];
            const found = users.some((user) => user.username === username && user.role === role);
            expect(found).toBe(true);
        });
    });

    test('口令错误时拒绝且不写登录态', ({ given, when, then, and }) => {
        let store: ReturnType<typeof makeStore>;
        let lastError: unknown;

        given('构建期已注入 admin 的 salt/hash/iterations（测试用固定值）', () => {
            // beforeAll 已注入
        });

        and('测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值', () => {
            store = makeStore();
        });

        when(/^派发 loginUser \{username:"([^"]+)", password:(.+)\}$/, async (username: string, token: string) => {
            await store
                .dispatch(loginUser({ username, password: resolvePassword(token) }))
                .unwrap()
                .catch((e) => { lastError = e; });
        });

        then(/^返回的错误信息应包含 "([^"]+)"$/, (fragment: string) => {
            expect(String(lastError)).toContain(fragment);
        });

        and('auth.isLoggedIn 应为 false', () => {
            expect(store.getState().auth.isLoggedIn).toBe(false);
        });

        and('localforage 的 ForumLoginedUserName 应为 null', async () => {
            await expect(localforageStore.getItem('ForumLoginedUserName')).resolves.toBeNull();
        });
    });

    test('非 admin 用户名一律拒绝', ({ given, when, then, and }) => {
        let store: ReturnType<typeof makeStore>;

        given('构建期已注入 admin 的 salt/hash/iterations（测试用固定值）', () => {
            // beforeAll 已注入
        });

        and('测试口令为环境变量 GM_ADMIN_TEST_PASSWORD 的值', () => {
            store = makeStore();
        });

        when(/^派发 loginUser \{username:"([^"]+)", password:(.+)\}$/, async (username: string, token: string) => {
            await store.dispatch(loginUser({ username, password: resolvePassword(token) })).unwrap().catch(() => undefined);
        });

        then('auth.isLoggedIn 应为 false', () => {
            expect(store.getState().auth.isLoggedIn).toBe(false);
        });

        and('localforage 的 ForumLoginedUserName 应为 null', async () => {
            await expect(localforageStore.getItem('ForumLoginedUserName')).resolves.toBeNull();
        });
    });

    test('访问 register 路由被重定向到 login', ({ given, when, then, and }) => {
        given('论坛路由以 HashRouter 启动', () => {
            window.localStorage.setItem('gm_forum_priority_migration_done', '1');
            window.location.hash = '#/';
        });

        when(/^访问 "([^"]+)"$/, async (hash: string) => {
            window.location.hash = hash;
            render(<App />);
            await waitFor(() => {
                expect(window.location.hash).toBe('#/login');
            });
        });

        then(/^当前路由应被替换为 "([^"]+)"$/, (expected: string) => {
            expect(window.location.hash).toBe(expected);
        });

        and('RegisterPage 组件不应被渲染', () => {
            expect(screen.queryByText('注册')).toBeNull();
        });
    });

    test('Header 不渲染注册入口', ({ given, when, then }) => {
        given('论坛语言为中文', () => {
            setLanguage('zh');
        });

        when('渲染论坛 Header', () => {
            renderWithProviders(<Header />, {
                preloadedState: {
                    auth: { isLoggedIn: false, username: null, loading: false, error: null },
                    forum: { tags: List(), tagsLoading: false, tagsError: null },
                },
            });
        });

        then('页面中与注册相关的按钮与链接数量应为 0', () => {
            const elements = Array.from(document.querySelectorAll('a,button'));
            const related = elements.filter((el) => {
                const text = (el.textContent || '').trim();
                const href = el.getAttribute('href') || '';
                return /注册/.test(text) || /register/i.test(text) || /register/i.test(href);
            });
            expect(related).toHaveLength(0);
        });
    });

    test('authSlice 不再导出注册能力', ({ then, and }) => {
        then(/^authSlice 模块不应导出 "registerUser"$/, () => {
            expect('registerUser' in authSliceModule).toBe(false);
        });

        and(/^authSlice 模块不应导出 "checkUsernameAvailability"$/, () => {
            expect('checkUsernameAvailability' in authSliceModule).toBe(false);
        });
    });
});
