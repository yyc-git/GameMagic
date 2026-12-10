// test-change: 死代码清理：prerender helper 从已删除的 scripts/generate-prerender.js 迁到 test/helpers/prerender，仅改 require 路径
// bug-files: packages/forum/src/api/forumService.ts, packages/forum/src/pages/HomePage.tsx, packages/forum/src/constants.ts, packages/forum/test/helpers/prerender.ts
import React from 'react';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { screen } from '@testing-library/react';
import * as ForumService from '../../../src/api/forumService';
import { COLLECTION_NAMES } from '../../../src/types';
import type { PostListResult } from '../../../src/types';
import { HomePage } from '../../../src/pages/HomePage';
import { AUTO_PATROL_AUTHOR_ID } from '../../../src/constants';
import { renderWithProviders } from '../../helpers/renderWithProviders';

const { fetchPrerenderPosts } = require('../../helpers/prerender');

const feature = loadFeature('./test/integration/forum-all-exclude-patrol/forum-all-exclude-patrol.feature');

const PATROL_TITLE = '【自动巡检】普通巡检帖';
const PATROL_PINNED_TITLE = '【自动巡检】置顶巡检帖';
const NORMAL_TITLE = '普通讨论帖';

type StoreRow = Record<string, unknown> & { _id: string };

const stores: Record<string, StoreRow[]> = {};

function matchRow(row: StoreRow, filters: Record<string, unknown>): boolean {
  return Object.entries(filters).every(([key, expected]) => {
    const cell = row[key];
    if (expected && typeof expected === 'object') {
      const marker = expected as { __nin?: string[]; __in?: string[]; __neq?: unknown };
      if (marker.__nin) return !marker.__nin.includes(String(cell));
      if (marker.__in) return marker.__in.includes(String(cell));
      if ('__neq' in marker) return cell !== marker.__neq;
    }
    return cell === expected;
  });
}

const mockDB = {
  command: {
    nin: (values: string[]) => ({ __nin: values }),
    in: (values: string[]) => ({ __in: values }),
    neq: (value: unknown) => ({ __neq: value }),
  },
  collection: (name: string) => {
    const rows = (stores[name] = stores[name] || []);
    const filters: Record<string, unknown> = {};
    let orderField: string | null = null;
    let orderDir = 'asc';
    let skipCount = 0;
    let limitCount = Number.MAX_SAFE_INTEGER;
    const api = {
      where(next: Record<string, unknown>) {
        Object.assign(filters, next);
        return api;
      },
      orderBy(field: string, dir: string) {
        orderField = field;
        orderDir = dir;
        return api;
      },
      skip(n: number) {
        skipCount = n;
        return api;
      },
      limit(n: number) {
        limitCount = n;
        return api;
      },
      count() {
        const total = rows.filter(row => matchRow(row, filters)).length;
        return Promise.resolve({ total });
      },
      get() {
        let data = rows.filter(row => matchRow(row, filters));
        if (orderField) {
          const field = orderField;
          const factor = orderDir === 'desc' ? -1 : 1;
          data = [...data].sort((a, b) => {
            const av = a[field] as number | string;
            const bv = b[field] as number | string;
            if (av === bv) return 0;
            return (av > bv ? 1 : -1) * factor;
          });
        }
        return Promise.resolve({ data: data.slice(skipCount, skipCount + limitCount) });
      },
    };
    return api;
  },
};

jest.mock('../../../src/api/cloudbase', () => ({
  ensureDB: () => Promise.resolve(mockDB),
  getCurrentUID: () => 'test-uid',
  ensureAuthenticated: () => Promise.resolve(),
}));

function resetStores(): void {
  Object.keys(stores).forEach(key => delete stores[key]);
}

function addPost(partial: Partial<StoreRow> & { _id: string; title: string }): void {
  const name = COLLECTION_NAMES.forum_posts;
  const posts = (stores[name] = stores[name] || []);
  posts.push({
    content: partial.title,
    contentPreview: partial.title,
    authorName: '普通用户',
    tagId: 't_discussion',
    tagName: '讨论',
    isPinned: false,
    isEssence: false,
    bugStatus: 'none',
    qaStatus: 'none',
    suggestionStatus: 'none',
    helpStatus: 'none',
    discussionStatus: 'open',
    viewCount: 10,
    commentCount: 0,
    likeCount: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    lastReplyAt: Date.now(),
    imageIds: [],
    commentDisabled: false,
    status: 'normal',
    ...partial,
  } as StoreRow);
}

function addPatrolPost(id: string, title: string, overrides: Partial<StoreRow> = {}): void {
  addPost({
    _id: id,
    title,
    authorId: AUTO_PATROL_AUTHOR_ID,
    authorName: 'gts-bot',
    tagId: 't_bug',
    tagName: 'bug',
    bugStatus: 'open',
    ...overrides,
  });
}

function addNormalPost(id: string, title: string, overrides: Partial<StoreRow> = {}): void {
  addPost({ _id: id, title, authorId: 'user-1', ...overrides });
}

function idsOf(posts: Array<{ _id?: string }>): Array<string | undefined> {
  return posts.map(post => post._id);
}

let lastResult: PostListResult | null = null;

defineFeature(feature, test => {
  beforeEach(() => {
    resetStores();
    lastResult = null;
  });

  test('排除巡检帖作者后列表不再返回巡检帖', ({ given, when, then, and }) => {
    given(/^数据库存在巡检帖和普通帖$/, () => {
      addPatrolPost('patrol1', PATROL_TITLE);
      addPatrolPost('patrol2', '【自动巡检】改名作者巡检帖', { authorName: 'gts-bot-renamed' });
      addNormalPost('normal1', NORMAL_TITLE);
    });

    when(/^以排除自动巡检作者的方式查询帖子列表$/, async () => {
      lastResult = await ForumService.getPostList({
        excludeAuthorIds: [AUTO_PATROL_AUTHOR_ID],
        page: 1,
        pageSize: 100,
      });
    });

    then(/^返回列表不含巡检帖$/, () => {
      expect(lastResult).not.toBeNull();
      expect(idsOf(lastResult!.posts)).not.toContain('patrol1');
      expect(idsOf(lastResult!.posts)).not.toContain('patrol2');
    });

    and(/^返回列表包含普通帖$/, () => {
      expect(idsOf(lastResult!.posts)).toContain('normal1');
    });
  });

  test('bug 分区仍可看到巡检帖', ({ given, when, then }) => {
    given(/^数据库存在巡检帖和普通帖$/, () => {
      addPatrolPost('patrol1', PATROL_TITLE);
      addNormalPost('normal1', NORMAL_TITLE);
    });

    when(/^以 bug 分区标签查询帖子列表（不排除作者）$/, async () => {
      lastResult = await ForumService.getPostList({ tagId: 't_bug', page: 1, pageSize: 100 });
    });

    then(/^返回列表包含巡检帖$/, () => {
      expect(idsOf(lastResult!.posts)).toContain('patrol1');
    });
  });

  test('缺少 authorId 的存量老帖不被排除', ({ given, when, then }) => {
    given(/^数据库存在一条缺少 authorId 的老帖和一条普通帖$/, () => {
      addPost({ _id: 'legacy1', title: '没有作者字段的老帖' });
      addNormalPost('normal1', NORMAL_TITLE);
    });

    when(/^以排除自动巡检作者的方式查询帖子列表$/, async () => {
      lastResult = await ForumService.getPostList({
        excludeAuthorIds: [AUTO_PATROL_AUTHOR_ID],
        page: 1,
        pageSize: 100,
      });
    });

    then(/^缺少 authorId 的老帖仍出现在列表中$/, () => {
      expect(idsOf(lastResult!.posts)).toContain('legacy1');
    });
  });

  test('排除后总数与列表条数口径一致', ({ given, when, then }) => {
    given(/^数据库存在 (\d+) 条巡检帖和 (\d+) 条普通帖$/, (patrolCount: string, normalCount: string) => {
      for (let i = 0; i < Number(patrolCount); i += 1) {
        addPatrolPost(`patrol${i}`, `${PATROL_TITLE}${i}`);
      }
      for (let i = 0; i < Number(normalCount); i += 1) {
        addNormalPost(`normal${i}`, `${NORMAL_TITLE}${i}`);
      }
    });

    when(/^以较大的分页尺寸排除自动巡检作者查询帖子列表$/, async () => {
      lastResult = await ForumService.getPostList({
        excludeAuthorIds: [AUTO_PATROL_AUTHOR_ID],
        page: 1,
        pageSize: 50,
      });
    });

    then(/^返回的 total 等于列表实际返回条数$/, () => {
      expect(lastResult!.posts).toHaveLength(3);
      expect(lastResult!.total).toBe(lastResult!.posts.length);
    });
  });

  test('首页全部列表不显示巡检帖', ({ given, when, then, and }) => {
    given(/^数据库存在普通巡检帖、置顶巡检帖和普通帖$/, () => {
      addPatrolPost('patrol1', PATROL_TITLE);
      addPatrolPost('patrolPinned', PATROL_PINNED_TITLE, { isPinned: true });
      addNormalPost('normal1', NORMAL_TITLE);
    });

    when(/^用户打开首页「全部」列表$/, async () => {
      renderWithProviders(<HomePage />);
      await screen.findAllByText(NORMAL_TITLE);
    });

    then(/^首页列表不出现巡检帖标题$/, () => {
      expect(screen.queryAllByText(PATROL_TITLE)).toHaveLength(0);
      expect(screen.queryAllByText(PATROL_PINNED_TITLE)).toHaveLength(0);
    });

    and(/^首页列表出现普通帖标题$/, () => {
      expect(screen.getAllByText(NORMAL_TITLE).length).toBeGreaterThan(0);
    });
  });

  test('首页预渲染静态列表不显示巡检帖', ({ given, when, then, and }) => {
    let prerenderPosts: Array<{ _id?: string }> = [];

    given(/^数据库存在巡检帖和普通帖$/, () => {
      addPatrolPost('patrol1', PATROL_TITLE);
      addNormalPost('normal1', NORMAL_TITLE);
    });

    when(/^生成首页预渲染静态列表$/, async () => {
      prerenderPosts = await fetchPrerenderPosts();
    });

    then(/^预渲染列表不含巡检帖$/, () => {
      expect(idsOf(prerenderPosts)).not.toContain('patrol1');
    });

    and(/^预渲染列表包含普通帖$/, () => {
      expect(idsOf(prerenderPosts)).toContain('normal1');
    });
  });
});
