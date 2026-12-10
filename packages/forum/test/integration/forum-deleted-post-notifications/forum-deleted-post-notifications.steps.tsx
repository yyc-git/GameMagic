// test-change: 死通知扫描逻辑从已删除的 scripts/deadNotifications.cjs 迁到 test/helpers，并做 F10 类型收窄，断言未动
import { COLLECTION_NAMES as COL } from '../../../src/types';
// bug-files: packages/forum/src/api/forumService.ts, packages/forum/src/api/notificationPostFilter.ts, packages/forum/cloudfunctions/gm-forum-notifications/index.js, packages/forum/test/helpers/deadNotifications.ts
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { FakeDoc } from '../../helpers/fakeStore';
import { DeleteOutlined } from '@ant-design/icons';
import { DELETE_NOTIFICATION_TYPES, getNotificationIcon, resolveNotificationClick } from '../../../src/utils/notification';

declare const require: any;

const feature = loadFeature(__dirname + '/forum-deleted-post-notifications.feature');

jest.mock('../../../src/api/cloudbase', () => {
  const state: any = {
    collections: new Map<string, Map<string, any>>(),
    postsLookupCalls: 0,
    postsQueryThrows: false,
    callFunctionCalls: [],
    callFunctionThrows: false,
    localRemoveThrows: false,
    collectionNames: [],
    removeReturnsZero: false,
    callFunctionHangs: false,
    postsQueryNeverResolves: false,
  };
  const getCol = (name: string) => {
    if (!state.collections.has(name)) state.collections.set(name, new Map());
    return state.collections.get(name);
  };
  const match = (doc: any, query: any) => Object.keys(query || {}).every((key) => {
    const cond = query[key];
    if (cond && typeof cond === 'object' && '__in' in cond) return cond.__in.indexOf(doc[key]) !== -1;
    if (cond && typeof cond === 'object' && '__gt' in cond) return String(doc[key] || '') > String(cond.__gt);
    return doc[key] === cond;
  });
  const rowsOf = (name: string, query: any, opts: any) => {
    if (name === COL.forum_posts && state.postsQueryThrows) throw new Error('posts query failed');
    let rows = Array.from(getCol(name).values()).filter((doc: any) => match(doc, query)).map((doc: any) => ({ ...doc }));
    if (opts.order) {
      const [field, dir] = opts.order;
      rows.sort((a: any, b: any) => Number(a[field] || 0) - Number(b[field] || 0));
      if (dir === 'desc') rows.reverse();
    }
    if (opts.skip) rows = rows.slice(opts.skip);
    if (opts.limit) rows = rows.slice(0, opts.limit);
    return rows;
  };
  const makeCol = (name: string) => {
    state.collectionNames.push(name);
    const opts: any = { query: {}, skip: 0, limit: 0, order: null };
    const builder: any = {
      where(q: any) { opts.query = q; return builder; },
      orderBy(field: string, dir: string) { opts.order = [field, dir]; return builder; },
      skip(n: number) { opts.skip = n; return builder; },
      limit(n: number) { opts.limit = n; return builder; },
      field() { return builder; },
      async get() {
        if (name === COL.forum_posts) {
          state.postsLookupCalls += 1;
          if (state.postsQueryNeverResolves) return new Promise(() => {});
        }
        return { data: rowsOf(name, opts.query, opts) };
      },
      async count() {
        return { total: rowsOf(name, opts.query, { order: null, skip: 0, limit: 0 }).length };
      },
      doc(id: string) {
        return {
          async get() {
            const doc = getCol(name).get(id);
            return { data: doc ? [{ ...doc }] : [] };
          },
          async set(payload: any) {
            getCol(name).set(id, { _id: id, ...payload });
            return { id };
          },
          async update(patch: any) {
            const prev = getCol(name).get(id) || { _id: id };
            const next: any = { ...prev };
            Object.keys(patch).forEach((key) => {
              const value = patch[key];
              if (value && typeof value === 'object' && '__inc' in value) next[key] = Number(next[key] || 0) + value.__inc;
              else next[key] = value;
            });
            getCol(name).set(id, next);
            return { id };
          },
          async remove() {
            if (state.localRemoveThrows && name === COL.forum_notifications) throw new Error('local remove failed');
            getCol(name).delete(id);
            return { deleted: 1 };
          },
        };
      },
      async add(payload: any) {
        const id = 'gen_' + (getCol(name).size + 1);
        getCol(name).set(id, { _id: id, ...payload });
        return { id };
      },
      async remove() {
        if (state.removeReturnsZero) return { deleted: 0 };
        const rows = rowsOf(name, opts.query, { order: null, skip: 0, limit: 0 });
        rows.forEach((row: any) => getCol(name).delete(row._id));
        return { deleted: rows.length };
      },
    };
    return builder;
  };
  const db: any = {
    command: {
      in: (values: unknown[]) => ({ __in: values }),
      gt: (value: any) => ({ __gt: value }),
      inc: (value: number) => ({ __inc: value }),
    },
    collection: (name: string) => makeCol(name),
    createCollection: async () => ({}),
  };
  state.db = db;
  const app = {
    database: () => db,
    callFunction: async (opts: any) => {
      state.callFunctionCalls.push(opts);
      if (state.callFunctionHangs) return new Promise(() => {});
      if (state.callFunctionThrows) throw new Error('callFunction failed');
      // 只做转发：真实删除逻辑在 cloudfunctions/gm-forum-notifications/index.js
      if (opts.data && opts.data.action === 'deleteByPost') {
        return { result: await mockNotificationsFn.deleteByPost(db, COL.forum_notifications, opts.data.postId) };
      }
      return { result: { ok: true } };
    },
  };
  return {
    ensureDB: async () => db,
    ensureCollection: async () => true,
    getCurrentUID: () => 'tester',
    getApp: () => app,
    __state: state,
  };
});

let mockNotificationsFn: any = null;
const cloudbaseMock: any = require('../../../src/api/cloudbase');
const forumService: any = require('../../../src/api/forumService');
const deadScripts: any = require('../../helpers/deadNotifications');
const notificationsFn: any = require('../../../cloudfunctions/gm-forum-notifications/index.js');
mockNotificationsFn = notificationsFn;

const g: any = global;
const frontendState = cloudbaseMock.__state;
function seed(collections: Map<string, Map<string, any>>, name: string, doc: any) {
  if (!collections.has(name)) collections.set(name, new Map());
  collections.get(name)!.set(doc._id, { ...doc });
}

function seedFrontend(name: string, doc: any) {
  seed(frontendState.collections, name, doc);
}

function frontendCol(name: string) {
  if (!frontendState.collections.has(name)) frontendState.collections.set(name, new Map());
  return frontendState.collections.get(name)!;
}

function resetFrontend() {
  frontendState.collections.clear();
  frontendState.postsLookupCalls = 0;
  frontendState.postsQueryThrows = false;
  frontendState.callFunctionCalls = [];
  frontendState.callFunctionThrows = false;
  frontendState.localRemoveThrows = false;
  frontendState.collectionNames = [];
  frontendState.removeReturnsZero = false;
  frontendState.callFunctionHangs = false;
  frontendState.postsQueryNeverResolves = false;
}

afterEach(() => {
  jest.useRealTimers();
});


function flush() {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

interface ScriptSeedDoc {
  _id: string;
  postId?: string;
  type?: string;
  [key: string]: unknown;
}

function makeScriptContext(seedDocs: ScriptSeedDoc[]) {
  const notifications = new Map<string, any>();
  const posts = new Map<string, any>();
  seedDocs.forEach((doc) => {
    if (doc._id.startsWith('p') && !doc.postId && !doc.type) posts.set(doc._id, { ...doc });
    else notifications.set(doc._id, { ...doc });
  });
  const contains = (doc: any, query: any) => Object.keys(query || {}).every((key) => {
    const cond = query[key];
    if (cond && typeof cond === 'object' && '__in' in cond) return cond.__in.indexOf(doc[key]) !== -1;
    if (cond && typeof cond === 'object' && '__gt' in cond) return String(doc[key] || '') > String(cond.__gt);
    return doc[key] === cond;
  });
  const makeCol = (store: Map<string, any>) => {
    const opts: any = { query: {}, limit: 0, order: null };
    const builder: any = {
      where(q: any) { opts.query = q; return builder; },
      orderBy(field: string, dir: string) { opts.order = [field, dir]; return builder; },
      limit(n: number) { opts.limit = n; return builder; },
      field() { return builder; },
      async get() {
        let rows = Array.from(store.values()).filter((doc: any) => contains(doc, opts.query)).map((doc: any) => ({ ...doc }));
        if (opts.order) {
          const [field, dir] = opts.order;
          rows.sort((a: any, b: any) => String(a[field] || '').localeCompare(String(b[field] || '')));
          if (dir === 'desc') rows.reverse();
        }
        if (opts.limit) rows = rows.slice(0, opts.limit);
        return { data: rows };
      },
      async remove() {
        const rows = Array.from(store.values()).filter((doc: any) => contains(doc, opts.query));
        rows.forEach((row: any) => store.delete(row._id));
        return { deleted: rows.length };
      },
    };
    return builder;
  };
  const command = {
    in: (values: unknown[]) => ({ __in: values }),
    gt: (value: any) => ({ __gt: value }),
  };
  return {
    command,
    envId: 'probe',
    names: { notifications: COL.forum_notifications, posts: COL.forum_posts },
    db: {
      command,
      collection: (name: string) => makeCol(name === COL.forum_posts ? posts : notifications),
    },
  };
}

defineFeature(feature, (test) => {
  beforeEach(() => {
    resetFrontend();
  });

  test('未读且帖子存在的通知在未读列表中可见', ({ given, and, when, then }) => {
    given(/^通知 "([^"]*)" 类型 "([^"]*)" 目标用户 "([^"]*)" 帖子 "([^"]*)" 未读$/, (id, type, user, postId) => {
      seedFrontend(COL.forum_notifications, { _id: id, type, targetUsername: user, sourceUsername: 'bob', postId, postTitle: 'TITLE', isRead: false, createdAt: 1 });
    });
    and(/^帖子 "([^"]*)" 存在$/, (postId) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: 'alice', title: 'TITLE' });
    });
    when(/^用户 "([^"]*)" 请求第 (\d+) 页通知且只取未读$/, async (user, page) => {
      g.result = await forumService.getNotifications(user, Number(page), 20, true);
    });
    then(/^返回通知包含 "([^"]*)" 且总数为 (\d+)$/, (id, total) => {
      const result = g.result;
      expect(result.notifications.map((n: any) => n._id)).toContain(id);
      expect(result.total).toBe(Number(total));
    });
  });

  test('未读但帖子已删的通知不出现在列表', ({ given, and, when, then }) => {
    given(/^通知 "([^"]*)" 类型 "([^"]*)" 目标用户 "([^"]*)" 帖子 "([^"]*)" 未读$/, (id, type, user, postId) => {
      seedFrontend(COL.forum_notifications, { _id: id, type, targetUsername: user, sourceUsername: 'bob', postId, postTitle: 'TITLE', isRead: false, createdAt: 1 });
    });
    and(/^帖子 "([^"]*)" 不存在$/, (postId) => {
      expect(frontendCol(COL.forum_posts).has(postId)).toBe(false);
    });
    when(/^用户 "([^"]*)" 请求第 (\d+) 页通知且只取未读$/, async (user, page) => {
      g.result = await forumService.getNotifications(user, Number(page), 20, true);
    });
    then(/^返回通知不包含 "([^"]*)"$/, (id) => {
      expect(g.result.notifications.map((n: any) => n._id)).not.toContain(id);
    });
  });

  test('已读但帖子已删的通知不出现在全部列表', ({ given, and, when, then }) => {
    given(/^通知 "([^"]*)" 类型 "([^"]*)" 目标用户 "([^"]*)" 帖子 "([^"]*)" 已读$/, (id, type, user, postId) => {
      seedFrontend(COL.forum_notifications, { _id: id, type, targetUsername: user, sourceUsername: 'bob', postId, postTitle: 'TITLE', isRead: true, createdAt: 1 });
    });
    and(/^帖子 "([^"]*)" 不存在$/, (postId) => {
      expect(frontendCol(COL.forum_posts).has(postId)).toBe(false);
    });
    when(/^用户 "([^"]*)" 请求第 (\d+) 页通知$/, async (user, page) => {
      g.result = await forumService.getNotifications(user, Number(page), 20, false);
    });
    then(/^返回通知不包含 "([^"]*)"$/, (id) => {
      expect(g.result.notifications.map((n: any) => n._id)).not.toContain(id);
    });
  });

  test('无 postId 的通知照常显示', ({ given, when, then }) => {
    given(/^通知 "([^"]*)" 类型 "([^"]*)" 目标用户 "([^"]*)" 无帖子 未读$/, (id, type, user) => {
      seedFrontend(COL.forum_notifications, { _id: id, type, targetUsername: user, sourceUsername: 'bob', postId: '', postTitle: '', isRead: false, createdAt: 1 });
    });
    when(/^用户 "([^"]*)" 请求第 (\d+) 页通知$/, async (user, page) => {
      g.result = await forumService.getNotifications(user, Number(page), 20, false);
    });
    then(/^返回通知包含 "([^"]*)"$/, (id) => {
      expect(g.result.notifications.map((n: any) => n._id)).toContain(id);
    });
  });

  test('过滤后总数保持数据库原始计数', ({ given, and, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条通知$/, (user, count) => {
      for (let i = 0; i < Number(count); i += 1) {
        const postId = i === Number(count) - 1 ? 'post_dead' : 'post_live_' + i;
        if (postId !== 'post_dead') seedFrontend(COL.forum_posts, { _id: postId, authorName: user, title: 'TITLE' });
        seedFrontend(COL.forum_notifications, { _id: 'n' + i, type: 'new_comment', targetUsername: user, postId, postTitle: 'TITLE', isRead: true, createdAt: i });
      }
    });
    and(/^其中 (\d+) 条通知的帖子 "([^"]*)" 不存在$/, () => {
      // 数据由上一步 seed，本步仅表达场景前提
    });
    when(/^用户 "([^"]*)" 请求第 (\d+) 页通知且每页 (\d+) 条$/, async (user, page, pageSize) => {
      g.result = await forumService.getNotifications(user, Number(page), Number(pageSize), false);
    });
    then(/^返回通知条数为 (\d+) 且总数为 (\d+)$/, (count, total) => {
      expect(g.result.notifications).toHaveLength(Number(count));
      expect(g.result.total).toBe(Number(total));
    });
  });

  test('帖子查询失败时整页原样返回', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条通知且当前页通知的帖子查询将失败$/, (user, count) => {
      for (let i = 0; i < Number(count); i += 1) {
        seedFrontend(COL.forum_notifications, { _id: 'n' + i, type: 'new_comment', targetUsername: user, postId: 'post_' + i, postTitle: 'TITLE', isRead: true, createdAt: i });
      }
      frontendState.postsQueryThrows = true;
    });
    when(/^用户 "([^"]*)" 请求第 (\d+) 页通知且每页 (\d+) 条$/, async (user, page, pageSize) => {
      g.result = await forumService.getNotifications(user, Number(page), Number(pageSize), false);
    });
    then(/^返回通知条数为 (\d+)$/, (count) => {
      expect(g.result.notifications).toHaveLength(Number(count));
    });
  });

  test('当页不足时向前补偿且不返回已删帖通知', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条通知且最新的 (\d+) 条帖子 "([^"]*)" 不存在$/, (user, total, deadCount, deadPostId) => {
      seedFrontend(COL.forum_posts, { _id: 'post_live', authorName: user, title: 'TITLE' });
      for (let i = 0; i < Number(total); i += 1) {
        const postId = i < Number(deadCount) ? deadPostId : 'post_live';
        seedFrontend(COL.forum_notifications, { _id: 'n' + i, type: 'new_comment', targetUsername: user, postId, postTitle: 'TITLE', isRead: true, createdAt: 1000 - i });
      }
      expect(frontendCol(COL.forum_posts).has(deadPostId)).toBe(false);
    });
    when(/^用户 "([^"]*)" 请求第 (\d+) 页通知且每页 (\d+) 条$/, async (user, page, pageSize) => {
      g.result = await forumService.getNotifications(user, Number(page), Number(pageSize), false);
    });
    then(/^返回通知条数为 (\d+) 且不包含已删帖通知$/, (count) => {
      const result = g.result;
      expect(result.notifications).toHaveLength(Number(count));
      expect(result.notifications.some((n: any) => n.postId === 'post_dead')).toBe(false);
      expect(frontendState.postsLookupCalls).toBeGreaterThan(0);
      expect(frontendState.postsLookupCalls).toBeLessThanOrEqual(3);
    });
  });

  test('未读计数排除已删帖子的通知', ({ given, and, when, then }) => {
    given(/^通知 "([^"]*)" 类型 "([^"]*)" 目标用户 "([^"]*)" 帖子 "([^"]*)" 未读$/, (id, type, user, postId) => {
      seedFrontend(COL.forum_notifications, { _id: id, type, targetUsername: user, sourceUsername: 'bob', postId, postTitle: 'TITLE', isRead: false, createdAt: 1 });
    });
    and(/^通知 "([^"]*)" 类型 "([^"]*)" 目标用户 "([^"]*)" 帖子 "([^"]*)" 未读$/, (id, type, user, postId) => {
      seedFrontend(COL.forum_notifications, { _id: id, type, targetUsername: user, sourceUsername: 'bob', postId, postTitle: 'TITLE', isRead: false, createdAt: 2 });
    });
    and(/^帖子 "([^"]*)" 存在$/, (postId) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: 'alice', title: 'TITLE' });
    });
    and(/^帖子 "([^"]*)" 不存在$/, (postId) => {
      expect(frontendCol(COL.forum_posts).has(postId)).toBe(false);
    });
    when(/^计算用户 "([^"]*)" 的未读通知数$/, async (user) => {
      g.unread = await forumService.getUnreadCount(user);
    });
    then(/^未读数为 (\d+)$/, (count) => {
      expect(g.unread).toBe(Number(count));
    });
  });

  test('未读计数在帖子查询失败时回退原始值', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条未读通知且帖子查询将失败$/, (user, count) => {
      for (let i = 0; i < Number(count); i += 1) {
        seedFrontend(COL.forum_notifications, { _id: 'n' + i, type: 'new_comment', targetUsername: user, postId: 'post_' + i, postTitle: 'TITLE', isRead: false, createdAt: i });
      }
      frontendState.postsQueryThrows = true;
    });
    when(/^计算用户 "([^"]*)" 的未读通知数$/, async (user) => {
      g.unread = await forumService.getUnreadCount(user);
    });
    then(/^未读数为 (\d+)$/, (count) => {
      expect(g.unread).toBe(Number(count));
    });
  });

  test('未读候选超过扫描上限时回退原始值', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条未读通知且其中 (\d+) 条帖子 "([^"]*)" 不存在$/, (user, count, deadCount, deadPostId) => {
      seedFrontend(COL.forum_posts, { _id: 'post_live', authorName: user, title: 'TITLE' });
      for (let i = 0; i < Number(count); i += 1) {
        const postId = i < Number(deadCount) ? deadPostId : 'post_live';
        seedFrontend(COL.forum_notifications, { _id: 'n' + i, type: 'new_comment', targetUsername: user, postId, postTitle: 'TITLE', isRead: false, createdAt: i });
      }
      expect(frontendCol(COL.forum_posts).has(deadPostId)).toBe(false);
    });
    when(/^计算用户 "([^"]*)" 的未读通知数$/, async (user) => {
      g.unread = await forumService.getUnreadCount(user);
    });
    then(/^未读数为 (\d+)$/, (count) => {
      expect(g.unread).toBe(Number(count));
    });
  });

  test('未读计数不把无 postId 的通知过滤掉', ({ given, when, then }) => {
    given(/^通知 "([^"]*)" 类型 "([^"]*)" 目标用户 "([^"]*)" 无帖子 未读$/, (id, type, user) => {
      seedFrontend(COL.forum_notifications, { _id: id, type, targetUsername: user, sourceUsername: 'bob', postId: '', postTitle: '', isRead: false, createdAt: 1 });
    });
    when(/^计算用户 "([^"]*)" 的未读通知数$/, async (user) => {
      g.unread = await forumService.getUnreadCount(user);
    });
    then(/^未读数为 (\d+)$/, (count) => {
      expect(g.unread).toBe(Number(count));
    });
  });

  test('删帖时按 postId 调用清理云函数并删除既有通知', ({ given, and, when, then }) => {
    given(/^帖子 "([^"]*)" 存在且作者为 "([^"]*)"$/, (postId, author) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: author, title: 'TITLE' });
    });
    and(/^存在携带帖子 "([^"]*)" 的通知 "([^"]*)"$/, (postId, id) => {
      seedFrontend(COL.forum_notifications, { _id: id, type: 'new_comment', targetUsername: 'alice', sourceUsername: 'bob', postId, postTitle: 'TITLE', isRead: false, createdAt: 1 });
    });
    when(/^管理员 "([^"]*)" 删除帖子 "([^"]*)"$/, async (deleter, postId) => {
      await forumService.deletePost(postId, deleter);
      await flush();
    });
    then(/^云函数 gm-forum-notifications 收到 deleteByPost 且 postId 为 "([^"]*)"$/, (postId) => {
      const call = frontendState.callFunctionCalls.find((item: any) => item.name === 'gm-forum-notifications' && item.data && item.data.action === 'deleteByPost');
      expect(call).toBeDefined();
      expect(call.data.postId).toBe(postId);
    });
    and(/^通知 "([^"]*)" 被删除$/, (id) => {
      expect(frontendCol(COL.forum_notifications).has(id)).toBe(false);
    });
  });

  test('删帖告知保留为无 postId 通知', ({ given, and, when, then }) => {
    given(/^帖子 "([^"]*)" 存在且作者为 "([^"]*)"$/, (postId, author) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: author, title: 'TITLE' });
    });
    and(/^用户 "([^"]*)" 是管理员$/, (user) => {
      seedFrontend(COL.forum_users, { _id: user, username: user, role: 'admin' });
    });
    and(/^用户 "([^"]*)" 订阅了帖子 "([^"]*)"$/, (user, postId) => {
      seedFrontend(COL.forum_subscriptions, { _id: 'sub_' + user, username: user, postId });
    });
    when(/^管理员 "([^"]*)" 删除帖子 "([^"]*)"$/, async (deleter, postId) => {
      await forumService.deletePost(postId, deleter);
      await flush();
    });
    then(/^存在类型为 "([^"]*)" 的通知且 postId 为空串$/, (type) => {
      const rows: FakeDoc[] = Array.from(frontendCol(COL.forum_notifications).values());
      const matched = rows.filter((row) => row.type === type);
      expect(matched.length).toBeGreaterThan(0);
      matched.forEach((row) => expect(row.postId).toBe(''));
    });
    and(/^存在类型为 "([^"]*)" 的通知且 postId 为空串$/, (type) => {
      const rows: FakeDoc[] = Array.from(frontendCol(COL.forum_notifications).values());
      const matched = rows.filter((row) => row.type === type);
      expect(matched.length).toBeGreaterThan(0);
      matched.forEach((row) => expect(row.postId).toBe(''));
    });
    and(/^存在类型为 "([^"]*)" 的通知且 postId 为空串$/, (type) => {
      const rows: FakeDoc[] = Array.from(frontendCol(COL.forum_notifications).values());
      const matched = rows.filter((row) => row.type === type);
      expect(matched.length).toBeGreaterThan(0);
      matched.forEach((row) => expect(row.postId).toBe(''));
    });
  });

  test('清理云函数失败不影响删帖主流程', ({ given, and, when, then }) => {
    given(/^帖子 "([^"]*)" 存在且作者为 "([^"]*)"$/, (postId, author) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: author, title: 'TITLE' });
    });
    and(/^通知清理云函数将失败$/, () => {
      frontendState.callFunctionThrows = true;
    });
    when(/^管理员 "([^"]*)" 删除帖子 "([^"]*)"$/, async (deleter, postId) => {
      g.deleteError = null;
      try {
        await forumService.deletePost(postId, deleter);
        await flush();
      } catch (error) {
        g.deleteError = error;
      }
    });
    then(/^删除结果成功$/, () => {
      expect(g.deleteError).toBeNull();
    });
    and(/^帖子 "([^"]*)" 在帖子表中不存在$/, (postId) => {
      expect(frontendCol(COL.forum_posts).has(postId)).toBe(false);
    });
  });

  test('无 postId 的通知不会被清理', ({ given, and, when, then }) => {
    given(/^帖子 "([^"]*)" 存在且作者为 "([^"]*)"$/, (postId, author) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: author, title: 'TITLE' });
    });
    and(/^存在无 postId 的通知 "([^"]*)"$/, (id) => {
      seedFrontend(COL.forum_notifications, { _id: id, type: 'producer_read_post', targetUsername: 'alice', sourceUsername: 'bob', postId: '', postTitle: '', isRead: false, createdAt: 1 });
    });
    when(/^管理员 "([^"]*)" 删除帖子 "([^"]*)"$/, async (deleter, postId) => {
      await forumService.deletePost(postId, deleter);
      await flush();
    });
    then(/^通知 "([^"]*)" 仍然存在$/, (id) => {
      expect(frontendCol(COL.forum_notifications).has(id)).toBe(true);
    });
  });

  test('删帖后通知列表不再展示该帖通知', ({ given, and, when, then }) => {
    given(/^帖子 "([^"]*)" 存在且作者为 "([^"]*)"$/, (postId, author) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: author, title: 'TITLE' });
    });
    and(/^存在携带帖子 "([^"]*)" 的通知 "([^"]*)"$/, (postId, id) => {
      seedFrontend(COL.forum_notifications, { _id: id, type: 'new_comment', targetUsername: 'alice', sourceUsername: 'bob', postId, postTitle: 'TITLE', isRead: false, createdAt: 1 });
    });
    when(/^管理员 "([^"]*)" 删除帖子 "([^"]*)"$/, async (deleter, postId) => {
      await forumService.deletePost(postId, deleter);
      await flush();
    });
    and(/^用户 "([^"]*)" 请求第 (\d+) 页通知$/, async (user, page) => {
      g.result = await forumService.getNotifications(user, Number(page), 20, false);
    });
    then(/^返回通知不包含 "([^"]*)"$/, (id) => {
      expect(g.result.notifications.map((n: any) => n._id)).not.toContain(id);
    });
  });

  test('存量死通知可被只读统计', ({ given, and, when, then }) => {
    given(/^存量数据有 (\d+) 条带 postId 的通知且其中 (\d+) 条帖子不存在$/, (total, deadCount) => {
      const notifications: ScriptSeedDoc[] = [];
      const posts: ScriptSeedDoc[] = [];
      for (let i = 0; i < Number(total); i += 1) {
        notifications.push({ _id: 'n' + i, postId: 'p' + i, type: 'new_comment', isRead: false, createdAt: i });
        if (i >= Number(deadCount)) posts.push({ _id: 'p' + i });
      }
      g.stock = { notifications, posts };
    });
    and(/^存量数据有 (\d+) 条无 postId 的通知$/, (count) => {
      for (let i = 0; i < Number(count); i += 1) {
        g.stock.notifications.push({ _id: 'sys' + i, postId: '', type: 'producer_read_post', isRead: false, createdAt: 100 });
      }
    });
    when('运行只读死通知扫描', async () => {
      const stock = g.stock;
      const ctx = makeScriptContext([...stock.notifications, ...stock.posts]);
      g.scanResult = await deadScripts.scanDeadNotifications(ctx, {});
    });
    then(/^死通知数为 (\d+) 且跳过无 postId 数为 (\d+)$/, (deadCount, skipped) => {
      const result = g.scanResult;
      expect(result.dead).toHaveLength(Number(deadCount));
      expect(result.skippedNoPostId).toBe(Number(skipped));
    });
  });

  test('存量清理脚本幂等', ({ given, when, then }) => {
    given(/^存量数据有 (\d+) 条死通知$/, (count) => {
      const notifications: ScriptSeedDoc[] = [];
      for (let i = 0; i < Number(count); i += 1) {
        notifications.push({ _id: 'dead' + i, postId: 'missing_' + i, type: 'new_comment', isRead: false, createdAt: i });
      }
      g.stock = { notifications, posts: [] };
    });
    when('运行死通知清理两次', async () => {
      const stock = g.stock;
      const ctx = makeScriptContext([...stock.notifications, ...stock.posts]);
      const firstScan = await deadScripts.scanDeadNotifications(ctx, {});
      g.firstDelete = await deadScripts.deleteDeadBatch(ctx, firstScan.dead);
      const secondScan = await deadScripts.scanDeadNotifications(ctx, {});
      g.secondDelete = await deadScripts.deleteDeadBatch(ctx, secondScan.dead);
    });
    then(/^第一次删除 (\d+) 条且第二次删除 (\d+) 条$/, (first, second) => {
      expect(g.firstDelete.deleted).toBe(Number(first));
      expect(g.secondDelete.deleted).toBe(Number(second));
    });
  });

  const seedClickNotification = (id: string, type: string, postId: string) => {
    seedFrontend(COL.forum_notifications, {
      _id: id,
      targetUsername: 'alice',
      sourceUsername: 'bob',
      type,
      postId,
      postTitle: 'TITLE_' + id,
      isRead: false,
      createdAt: 1,
    });
  };

  const runClick = async (id: string) => {
    const item = frontendCol(COL.forum_notifications).get(id);
    g.clickAction = resolveNotificationClick(item);
    if (g.clickAction.markReadId) {
      await forumService.markAsRead(id);
    }
  };

  test('delete_post 告知点击不跳转且标记本条已读', ({ given, when, then, and }) => {
    given(/^用户 "([^"]*)" 有一条通知 "([^"]*)" 类型 "([^"]*)" 且 postId 为空$/, (_u, id, type) => {
      seedClickNotification(id, type, '');
    });
    when(/^用户点击通知 "([^"]*)"$/, async (id) => {
      await runClick(id);
    });
    then(/^点击动作不跳转且标记已读 id 为 "([^"]*)"$/, (id) => {
      expect(g.clickAction.navigate).toBe(false);
      expect(g.clickAction.markReadId).toBe(id);
    });
    and(/^通知 "([^"]*)" 的 isRead 为 true$/, (id) => {
      expect(frontendCol(COL.forum_notifications).get(id).isRead).toBe(true);
    });
  });

  test('admin_delete_post 告知点击不跳转且标记本条已读', ({ given, when, then, and }) => {
    given(/^用户 "([^"]*)" 有一条通知 "([^"]*)" 类型 "([^"]*)" 且 postId 为空$/, (_u, id, type) => {
      seedClickNotification(id, type, '');
    });
    when(/^用户点击通知 "([^"]*)"$/, async (id) => {
      await runClick(id);
    });
    then(/^点击动作不跳转且标记已读 id 为 "([^"]*)"$/, (id) => {
      expect(g.clickAction.navigate).toBe(false);
      expect(g.clickAction.markReadId).toBe(id);
    });
    and(/^通知 "([^"]*)" 的 isRead 为 true$/, (id) => {
      expect(frontendCol(COL.forum_notifications).get(id).isRead).toBe(true);
    });
  });

  test('post_subscribed_delete 告知点击不跳转且标记本条已读', ({ given, when, then, and }) => {
    given(/^用户 "([^"]*)" 有一条通知 "([^"]*)" 类型 "([^"]*)" 且 postId 为空$/, (_u, id, type) => {
      seedClickNotification(id, type, '');
    });
    when(/^用户点击通知 "([^"]*)"$/, async (id) => {
      await runClick(id);
    });
    then(/^点击动作不跳转且标记已读 id 为 "([^"]*)"$/, (id) => {
      expect(g.clickAction.navigate).toBe(false);
      expect(g.clickAction.markReadId).toBe(id);
    });
    and(/^通知 "([^"]*)" 的 isRead 为 true$/, (id) => {
      expect(frontendCol(COL.forum_notifications).get(id).isRead).toBe(true);
    });
  });

  test('普通帖级通知点击跳转并标记整帖已读', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有一条通知 "([^"]*)" 类型 "([^"]*)" 且 postId 为 "([^"]*)"$/, (_u, id, type, postId) => {
      seedClickNotification(id, type, postId);
    });
    when(/^用户点击通知 "([^"]*)"$/, async (id) => {
      await runClick(id);
    });
    then('点击动作跳转并标记整帖已读', () => {
      expect(g.clickAction.navigate).toBe(true);
      expect(g.clickAction.markReadByPost).toBe(true);
      expect(g.clickAction.markReadId).toBeUndefined();
    });
  });

  test('第 2 页与第 1 页无重复且不缺项', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条通知且第 (\d+) 到 (\d+) 条的帖子不存在$/, (username, total, deadFrom, deadTo) => {
      const from = Number(deadFrom) - 1;
      const to = Number(deadTo) - 1;
      const expected: string[] = [];
      for (let i = 0; i < Number(total); i += 1) {
        const id = 'pg' + i;
        const postId = 'pp' + i;
        seedFrontend(COL.forum_notifications, {
          _id: id,
          targetUsername: username,
          sourceUsername: 'bob',
          type: 'new_comment',
          postId,
          postTitle: 'TITLE_' + i,
          isRead: false,
          createdAt: 1000 - i,
        });
        if (i < from || i > to) {
          seedFrontend(COL.forum_posts, { _id: postId, authorName: 'bob', title: 'TITLE_' + i });
          expected.push(id);
        }
      }
      g.expectedPageIds = expected.slice(0, 40);
    });
    when(/^用户 "([^"]*)" 请求第 1 页和第 2 页通知且每页 (\d+) 条$/, async (username, pageSize) => {
      g.page1 = await forumService.getNotifications(username, 1, Number(pageSize), false);
      g.page2 = await forumService.getNotifications(username, 2, Number(pageSize), false);
    });
    then(/^两页合计 (\d+) 条通知的 _id 无重复且按存活顺序不缺项$/, (expectedTotal) => {
      const ids = [...g.page1.notifications, ...g.page2.notifications].map((n: any) => n._id);
      expect(ids).toHaveLength(Number(expectedTotal));
      expect(new Set(ids).size).toBe(Number(expectedTotal));
      expect(ids).toEqual(g.expectedPageIds);
    });
  });

  test('云函数清理与本地兜底同时失败时删帖仍成功', ({ given, and, when, then }) => {
    given(/^帖子 "([^"]*)" 存在且作者为 "([^"]*)"$/, (postId, author) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: author, title: 'DEAD_TITLE' });
      g.currentPost = postId;
      g.currentAuthor = author;
    });
    and(/^通知 "([^"]*)" 携带帖子 "([^"]*)"$/, (id, postId) => {
      seedFrontend(COL.forum_notifications, {
        _id: id,
        targetUsername: 'alice',
        sourceUsername: 'bob',
        type: 'new_comment',
        postId,
        postTitle: 'DEAD_TITLE',
        isRead: false,
        createdAt: 1,
      });
    });
    and('清理云函数与本地兜底都将失败', () => {
      frontendState.callFunctionThrows = true;
      frontendState.localRemoveThrows = true;
    });
    when(/^管理员 "([^"]*)" 删除帖子 "([^"]*)"$/, async (mod, postId) => {
      g.deleteResolved = false;
      try {
        await forumService.deletePost(postId, mod);
        g.deleteResolved = true;
      } catch (error) {
        g.deleteError = error;
      }
    });
    then(/^删除帖子操作正常 resolve、帖子 "([^"]*)" 已不存在且通知 "([^"]*)" 仍在$/, (postId, notificationId) => {
      expect(g.deleteResolved).toBe(true);
      expect(frontendCol(COL.forum_posts).has(postId)).toBe(false);
      expect(frontendCol(COL.forum_notifications).has(notificationId)).toBe(true);
    });
  });

  test('120 条同帖通知可被本地兜底分批清理完', ({ given, and, when, then }) => {
    given(/^帖子 "([^"]*)" 存在且作者为 "([^"]*)"$/, (postId, author) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: author, title: 'BULK_TITLE' });
      g.currentPost = postId;
      g.currentAuthor = author;
    });
    and(/^存在 (\d+) 条携带帖子 "([^"]*)" 的通知$/, (count, postId) => {
      for (let i = 0; i < Number(count); i += 1) {
        seedFrontend(COL.forum_notifications, {
          _id: 'bulk_n' + i,
          targetUsername: 'bob',
          sourceUsername: 'carol',
          type: 'new_comment',
          postId,
          postTitle: 'BULK_TITLE',
          isRead: false,
          createdAt: i,
        });
      }
    });
    and('云函数清理将失败', () => {
      frontendState.callFunctionThrows = true;
    });
    when(/^管理员 "([^"]*)" 删除帖子 "([^"]*)"$/, async (mod, postId) => {
      await forumService.deletePost(postId, mod);
    });
    then(/^携带帖子 "([^"]*)" 的通知剩余 (\d+) 条$/, (postId, remaining) => {
      const rows = Array.from(frontendCol(COL.forum_notifications).values()).filter((n: any) => n.postId === postId);
      expect(rows).toHaveLength(Number(remaining));
    });
  });

  test('未读候选超过扫描上限时按已扫描死通知数保守回退', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条未读通知且最新 (\d+) 条帖子不存在$/, (username, total, deadNewest) => {
      const totalNum = Number(total);
      const deadNum = Number(deadNewest);
      for (let i = 0; i < totalNum; i += 1) {
        const postId = 'scan_post_' + i;
        seedFrontend(COL.forum_notifications, {
          _id: 'scan_n' + i,
          targetUsername: username,
          sourceUsername: 'bob',
          type: 'new_comment',
          postId,
          postTitle: 'SCAN_' + i,
          isRead: false,
          createdAt: i + 1,
        });
        if (i < totalNum - deadNum) {
          seedFrontend(COL.forum_posts, { _id: postId, authorName: 'bob', title: 'SCAN_' + i });
        }
      }
    });
    when(/^计算用户 "([^"]*)" 的未读通知数$/, async (username) => {
      g.unreadCount = await forumService.getUnreadCount(username);
    });
    then(/^未读数为 (\d+)$/, (expected) => {
      expect(g.unreadCount).toBe(Number(expected));
    });
  });

  test('post_subscribed_delete 有专属图标与文案', ({ when, then }) => {
    when(/^查询 "([^"]*)" 的图标与文案$/, (type) => {
      g.icon = getNotificationIcon(type);
      g.otherIcon = getNotificationIcon('like_post');
      g.isDeleteType = (DELETE_NOTIFICATION_TYPES as readonly string[]).indexOf(type) !== -1;
    });
    then(/"([^"]*)" 的图标为删除类图标且文案与其它类型不同$/, (type) => {
      expect(g.icon.type).toBe(DeleteOutlined);
      expect(g.icon.type).not.toBe(g.otherIcon.type);
      expect(g.isDeleteType).toBe(true);
      expect(type).toBe('post_subscribed_delete');
    });
  });

  test('真实云函数按 postId 分批删除并返回条数', ({ given, when, then }) => {
    given(/^数据库中有 (\d+) 条携带帖子 "([^"]*)" 的通知$/, (count, postId) => {
      for (let i = 0; i < Number(count); i += 1) {
        seedFrontend(COL.forum_notifications, {
          _id: 'cf_' + i,
          targetUsername: 'bob',
          type: 'new_comment',
          postId,
          isRead: false,
          createdAt: i,
        });
      }
      g.cfPostId = postId;
    });
    when(/^调用真实云函数 deleteByPost 删除 "([^"]*)"$/, async (postId) => {
      g.cfResult = await notificationsFn.deleteByPost(cloudbaseMock.__state.db, COL.forum_notifications, postId);
      for (let i = 0; i < 3; i += 1) {
        seedFrontend(COL.forum_notifications, {
          _id: 'cf_client_' + i,
          targetUsername: 'bob',
          type: 'new_comment',
          postId: 'cf_client',
          isRead: false,
          createdAt: i,
        });
      }
      // 客户端路径：callFunction mock 只转发，真实云函数执行删除并把计数带回
      g.clientResult = await forumService.callNotificationCloudFunction('deleteByPost', 'mod', 'cf_client');
    });
    then(/^云函数返回 deleted 为 (\d+) 且剩余 (\d+) 条$/, (deleted, remaining) => {
      expect(g.cfResult.deleted).toBe(Number(deleted));
      const rows = Array.from(frontendCol(COL.forum_notifications).values())
        .filter((row: any) => row.postId === g.cfPostId);
      expect(rows).toHaveLength(Number(remaining));
      expect(g.clientResult.result.deleted).toBe(3);
    });
  });

  test('postId 为 null 或 undefined 按非帖级通知处理', ({ given, and, when, then }) => {
    given(/^用户 "([^"]*)" 的通知 "([^"]*)" 的 postId 为 (null|undefined)$/, (username, id, kind) => {
      seedFrontend(COL.forum_notifications, {
        _id: id,
        targetUsername: username,
        sourceUsername: 'bob',
        type: 'new_comment',
        postId: kind === 'null' ? null : undefined,
        postTitle: 'NULLABLE',
        isRead: false,
        createdAt: 1,
      });
    });
    and(/^用户 "([^"]*)" 的通知 "([^"]*)" 的 postId 为 (null|undefined)$/, (username, id, kind) => {
      seedFrontend(COL.forum_notifications, {
        _id: id,
        targetUsername: username,
        sourceUsername: 'bob',
        type: 'new_comment',
        postId: kind === 'null' ? null : undefined,
        postTitle: 'NULLABLE',
        isRead: false,
        createdAt: 2,
      });
    });
    when(/^用户 "([^"]*)" 请求第 1 页通知$/, async (username) => {
      g.result = await forumService.getNotifications(username, 1, 20, false);
    });
    then(/^返回通知包含 "([^"]*)" 和 "([^"]*)"$/, (first, second) => {
      const ids = g.result.notifications.map((row: any) => row._id);
      expect(ids).toContain(first);
      expect(ids).toContain(second);
    });
    and(/^点击 "([^"]*)" 不跳转且标记已读$/, async (id) => {
      const item = frontendCol(COL.forum_notifications).get(id);
      const action = resolveNotificationClick(item);
      expect(action.navigate).toBe(false);
      expect(action.markReadId).toBe(id);
    });
  });

  test('整页全为死通知时返回空列表且 total 保持原始值', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条通知且全部帖子不存在$/, (username, total) => {
      for (let i = 0; i < Number(total); i += 1) {
        seedFrontend(COL.forum_notifications, {
          _id: 'all_dead_' + i,
          targetUsername: username,
          sourceUsername: 'bob',
          type: 'new_comment',
          postId: 'missing_post_' + i,
          postTitle: 'DEAD_' + i,
          isRead: false,
          createdAt: 100 - i,
        });
      }
    });
    when(/^用户 "([^"]*)" 请求第 1 页通知且每页 (\d+) 条$/, async (username, pageSize) => {
      g.result = await forumService.getNotifications(username, 1, Number(pageSize), false);
    });
    then(/^返回通知条数为 (\d+) 且总数为 (\d+)$/, (count, total) => {
      expect(g.result.notifications).toHaveLength(Number(count));
      expect(g.result.total).toBe(Number(total));
    });
  });

  test('旧版带 postId 的删帖通知被读侧过滤', ({ given, and, when, then }) => {
    given(/^通知 "([^"]*)" 类型 "([^"]*)" 目标用户 "([^"]*)" 帖子 "([^"]*)" 未读$/, (id, type, username, postId) => {
      seedFrontend(COL.forum_notifications, {
        _id: id,
        targetUsername: username,
        sourceUsername: 'mod',
        type,
        postId,
        postTitle: 'LEGACY_DELETE',
        isRead: false,
        createdAt: 1,
      });
    });
    and(/^帖子 "([^"]*)" 不存在$/, () => {
      // 不 seed gm_forum_posts 即为不存在
    });
    when(/^用户 "([^"]*)" 请求第 1 页通知$/, async (username) => {
      g.result = await forumService.getNotifications(username, 1, 20, false);
    });
    then(/^返回通知不包含 "([^"]*)"$/, (id) => {
      expect(g.result.notifications.map((row: any) => row._id)).not.toContain(id);
    });
  });

  test('云函数返回 deleted 为 0 时不回落到批大小', ({ given, and, when, then }) => {
    given(/^数据库中有 (\d+) 条携带帖子 "([^"]*)" 的通知$/, (count, postId) => {
      for (let i = 0; i < Number(count); i += 1) {
        seedFrontend(COL.forum_notifications, {
          _id: 'm1_' + i,
          targetUsername: 'bob',
          type: 'new_comment',
          postId,
          isRead: false,
          createdAt: i,
        });
      }
    });
    and(/^删除操作返回 deleted 为 0$/, () => {
      frontendState.removeReturnsZero = true;
    });
    when(/^调用真实云函数 deleteByPost 删除 "([^"]*)"$/, async (postId) => {
      g.cfResult = await notificationsFn.deleteByPost(cloudbaseMock.__state.db, COL.forum_notifications, postId);
    });
    then(/^云函数返回 deleted 为 (\d+) 且通知剩余 (\d+) 条$/, (deleted, remaining) => {
      expect(g.cfResult.deleted).toBe(Number(deleted));
      const rows = Array.from(frontendCol(COL.forum_notifications).values())
        .filter((row: any) => row.postId === 'm1_post');
      expect(rows).toHaveLength(Number(remaining));
    });
  });

  test('main 的 deleteByPost 分支删除正确集合', ({ given, when, then }) => {
    given(/^数据库中有 (\d+) 条携带帖子 "([^"]*)" 的通知$/, (count, postId) => {
      for (let i = 0; i < Number(count); i += 1) {
        seedFrontend(COL.forum_notifications, {
          _id: 'main_' + i,
          targetUsername: 'bob',
          type: 'new_comment',
          postId,
          isRead: false,
          createdAt: i,
        });
      }
    });
    when(/^调用云函数 main 执行 deleteByPost 删除 "([^"]*)"$/, async (postId) => {
      // 云函数集合解析由 GM_FORUM_DB_ENV 控制；测试只允许命中 _local。
      process.env.GM_FORUM_DB_ENV = 'local';
      notificationsFn.__setDatabase(cloudbaseMock.__state.db);
      frontendState.collectionNames = [];
      g.mainResult = await notificationsFn.main({ action: 'deleteByPost', postId });
    });
    then(/^删除集合名为 "([^"]*)" 且 deleted 为 (\d+)$/, (collectionName, deleted) => {
      expect(frontendState.collectionNames.length).toBeGreaterThan(0);
      expect(frontendState.collectionNames.every((name: string) => name === collectionName)).toBe(true);
      expect(g.mainResult.deleted).toBe(Number(deleted));
    });
  });

  test('云函数清理超时走本地兜底且删帖 resolve', ({ given, and, when, then }) => {
    given(/^帖子 "([^"]*)" 存在且作者为 "([^"]*)"$/, (postId, author) => {
      seedFrontend(COL.forum_posts, { _id: postId, authorName: author, title: 'TIMEOUT_TITLE' });
    });
    and(/^通知 "([^"]*)" 携带帖子 "([^"]*)"$/, (id, postId) => {
      seedFrontend(COL.forum_notifications, {
        _id: id,
        targetUsername: 'alice',
        sourceUsername: 'bob',
        type: 'new_comment',
        postId,
        postTitle: 'TIMEOUT_TITLE',
        isRead: false,
        createdAt: 1,
      });
    });
    and('云函数清理将挂起不返回', () => {
      jest.useFakeTimers();
      frontendState.callFunctionHangs = true;
    });
    when(/^管理员 "([^"]*)" 在假定时器推进 (\d+) 秒后删除帖子 "([^"]*)"$/, async (mod, seconds, postId) => {
      g.deleteResolved = false;
      const pending = forumService.deletePost(postId, mod).then(() => {
        g.deleteResolved = true;
      });
      await jest.advanceTimersByTimeAsync(Number(seconds) * 1000);
      await pending;
    });
    then(/^删除帖子操作正常 resolve 且帖子 "([^"]*)" 已不存在$/, (postId) => {
      expect(g.deleteResolved).toBe(true);
      expect(frontendCol(COL.forum_posts).has(postId)).toBe(false);
    });
  });

  test('帖子反查超时按 fail-open 返回原页', ({ given, when, then }) => {
    given(/^用户 "([^"]*)" 有 (\d+) 条通知且帖子反查将超时$/, (username, total) => {
      for (let i = 0; i < Number(total); i += 1) {
        seedFrontend(COL.forum_notifications, {
          _id: 'to_' + i,
          targetUsername: username,
          sourceUsername: 'bob',
          type: 'new_comment',
          postId: 'to_post_' + i,
          postTitle: 'TO_' + i,
          isRead: false,
          createdAt: 10 - i,
        });
      }
      jest.useFakeTimers();
      frontendState.postsQueryNeverResolves = true;
    });
    when(/^用户 "([^"]*)" 在假定时器推进 (\d+) 秒后请求第 1 页通知$/, async (username, seconds) => {
      const pending = forumService.getNotifications(username, 1, 20, false).then((result: any) => {
        g.result = result;
      });
      await jest.advanceTimersByTimeAsync(Number(seconds) * 1000);
      await pending;
    });
    then(/^返回通知条数为 (\d+) 且总数为 (\d+)$/, (count, total) => {
      expect(g.result.notifications).toHaveLength(Number(count));
      expect(g.result.total).toBe(Number(total));
    });
  });
});
