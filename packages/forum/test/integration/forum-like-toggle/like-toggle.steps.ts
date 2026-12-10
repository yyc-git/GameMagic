import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for forum like toggle fix.
 *
 * Mocks CloudBase db layer and directly calls likePost() to verify
 * the toggle behavior (check-then-act, not try-add-catch-unique).
 */
import { defineFeature, loadFeature } from 'jest-cucumber';

// ============================================================
// CloudBase DB Mock — in-memory stores simulating TDS behavior
// ============================================================

const stores: Record<string, any[]> = {};
let idCounter = 1;

function isInc(val: unknown): val is { __inc: number } {
  return typeof val === 'object' && val !== null && '__inc' in (val as any);
}
function isRemove(val: unknown): val is { __remove: true } {
  return typeof val === 'object' && val !== null && '__remove' in (val as any);
}

function matchesFilter(item: any, filter: Record<string, unknown>): boolean {
  for (const [key, val] of Object.entries(filter)) {
    if (typeof val === 'object' && val !== null && '__neq' in (val as any)) {
      if (item[key] === (val as any).__neq) return false;
    } else if (item[key] !== val) {
      return false;
    }
  }
  return true;
}

function makeDocRef(collectionName: string, docId: string) {
  return {
    get: () => {
      const col = stores[collectionName] || [];
      const doc = col.find((d: any) => d._id === docId);
      return Promise.resolve({ data: doc || null });
    },
    update: (data: Record<string, unknown>) => {
      const col = stores[collectionName] || [];
      const idx = col.findIndex((d: any) => d._id === docId);
      if (idx !== -1) {
        for (const [key, val] of Object.entries(data)) {
          if (isInc(val)) {
            col[idx][key] = (col[idx][key] || 0) + val.__inc;
          } else if (isRemove(val)) {
            delete col[idx][key];
          } else {
            (col[idx] as any)[key] = val;
          }
        }
      }
      return Promise.resolve();
    },
    remove: () => {
      const col = stores[collectionName] || [];
      const idx = col.findIndex((d: any) => d._id === docId);
      if (idx !== -1) col.splice(idx, 1);
      return Promise.resolve();
    },
  };
}

function makeQuery(collectionName: string, filters: Record<string, unknown>[]) {
  let _limit: number | undefined;
  const self: any = {
    limit: (n: number) => { _limit = n; return self; },
    get: () => {
      let items = [...(stores[collectionName] || [])];
      for (const f of filters) items = items.filter(item => matchesFilter(item, f));
      if (_limit !== undefined) items = items.slice(0, _limit);
      return Promise.resolve({ data: items });
    },
    count: () => {
      let items = [...(stores[collectionName] || [])];
      for (const f of filters) items = items.filter(item => matchesFilter(item, f));
      return Promise.resolve({ total: items.length });
    },
  };
  return self;
}

const mockDB = {
  command: {
    inc: (n: number) => ({ __inc: n }),
    remove: () => ({ __remove: true } as const),
    neq: (val: unknown) => ({ __neq: val }),
  },
  collection: (name: string) => {
    if (!stores[name]) stores[name] = [];
    const col = stores[name];
    return {
      add: (data: any) => {
        const _id = String(idCounter++);
        col.push({ ...data, _id });
        // CloudBase TDS — no unique constraint, add always succeeds
        return Promise.resolve({ id: _id });
      },
      doc: (id: string) => makeDocRef(name, id),
      where: (filter: Record<string, unknown>) => makeQuery(name, [filter]),
    };
  },
};

jest.mock('../../../src/api/cloudbase', () => ({
  ensureDB: jest.fn(() => Promise.resolve(mockDB)),
  getCurrentUID: jest.fn(() => Promise.resolve('mock-uid')),
  ensureAuthenticated: jest.fn(() => Promise.resolve()),
  initCloudBase: jest.fn(() => Promise.resolve()),
  ensureCollection: jest.fn(() => Promise.resolve(true)),
}));

import { likePost } from '../../../src/api/forumService';

// ============================================================
// Test helpers
// ============================================================

function resetStores(): void {
  Object.keys(stores).forEach(k => delete stores[k]);
  idCounter = 1;
}

function addPost(postId: string, likeCount: number): void {
  const posts = (stores[COL.forum_posts] = stores[COL.forum_posts] || []);
  posts.push({
    _id: postId,
    title: 'Test Post',
    content: 'Content',
    authorName: 'player1',
    tagName: '讨论',
    likeCount,
    viewCount: 0,
    commentCount: 0,
    isPinned: false,
    isEssence: false,
    bugStatus: null,
    imageIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    lastReplyAt: Date.now(),
  });
}

function addLike(postId: string, username: string): void {
  (stores[COL.forum_likes] = stores[COL.forum_likes] || []).push({
    postId,
    username,
    createdAt: Date.now(),
  });
}

function getLike(postId: string, username: string): any {
  return (stores[COL.forum_likes] || []).find(
    (l: any) => l.postId === postId && l.username === username,
  );
}

function getLikeCount(postId: string, username: string): number {
  return (stores[COL.forum_likes] || []).filter(
    (l: any) => l.postId === postId && l.username === username,
  ).length;
}

function getPostCount(postId: string): number {
  const post = (stores[COL.forum_posts] || []).find((p: any) => p._id === postId);
  return post?.likeCount ?? 0;
}

// ============================================================
// Feature definition
// ============================================================

const feature = loadFeature('test/integration/forum-like-toggle/like-toggle.feature');

defineFeature(feature, (test) => {
  let lastResult: { liked: boolean; likeCount: number } | null = null;

  beforeEach(() => {
    resetStores();
    lastResult = null;
  });

  // ============================
  // Scenario 1: 未点赞 → 点赞
  // ============================

  test('未点赞 → 点赞（首次）', ({ given, and, when, then }) => {
    given(/^the user "([^"]+)" is logged in$/, () => {});

    given(/^用户 "([^"]+)" 未点赞帖子 "([^"]+)"$/, () => {});

    and(/^帖子 "([^"]+)" 的 likeCount 为 (\d+)$/, (postId: string, count: string) => {
      addPost(postId, Number(count));
    });

    when(/^用户 "([^"]+)" 调用 likePost\("([^"]+)", "([^"]+)"\)/, async (_user: string, postId: string, username: string) => {
      lastResult = await likePost(postId, username);
    });

    then(/^likePost 返回 \{ liked: (true|false), likeCount: (\d+) \}$/, (liked: string, count: string) => {
      expect(lastResult).toEqual({ liked: liked === 'true', likeCount: Number(count) });
    });

    and(/^gm_forum_likes 集合中存在 \{ postId: "([^"]+)", username: "([^"]+)" \} 的点赞记录$/, (postId: string, username: string) => {
      expect(getLike(postId, username)).toBeDefined();
    });

    and(/^帖子 "([^"]+)" 的 likeCount 实际为 (\d+)$/, (postId: string, count: string) => {
      expect(getPostCount(postId)).toBe(Number(count));
    });
  });

  // ============================
  // Scenario 2: 已点赞 → 取消点赞
  // ============================

  test('已点赞 → 取消点赞', ({ given, and, when, then }) => {
    given(/^the user "([^"]+)" is logged in$/, () => {});

    given(/^用户 "([^"]+)" 已点赞帖子 "([^"]+)"$/, (_username: string, postId: string) => {
      addLike(postId, _username);
    });

    and(/^gm_forum_likes 集合中存在 \{ postId: "([^"]+)", username: "([^"]+)" \} 的记录$/, (postId: string, username: string) => {
      expect(getLike(postId, username)).toBeDefined();
    });

    and(/^帖子 "([^"]+)" 的 likeCount 为 (\d+)$/, (postId: string, count: string) => {
      addPost(postId, Number(count));
    });

    when(/^用户 "([^"]+)" 调用 likePost\("([^"]+)", "([^"]+)"\)/, async (_user: string, postId: string, username: string) => {
      lastResult = await likePost(postId, username);
    });

    then(/^likePost 返回 \{ liked: (true|false), likeCount: (\d+) \}$/, (liked: string, count: string) => {
      expect(lastResult).toEqual({ liked: liked === 'true', likeCount: Number(count) });
    });

    and(/^gm_forum_likes 集合中不存在 \{ postId: "([^"]+)", username: "([^"]+)" \} 的记录$/, (postId: string, username: string) => {
      expect(getLike(postId, username)).toBeUndefined();
    });

    and(/^帖子 "([^"]+)" 的 likeCount 实际为 (\d+)$/, (postId: string, count: string) => {
      expect(getPostCount(postId)).toBe(Number(count));
    });
  });

  // ============================
  // Scenario 3: 来回点赞
  // ============================

  test('来回点赞（回归守卫）', ({ given, and, when, then }) => {
    // 1. background
    given(/^the user "([^"]+)" is logged in$/, () => {});

    // 2. not liked
    given(/^用户 "([^"]+)" 未点赞帖子 "([^"]+)"$/, () => {});

    // 3. post exists with likeCount 0
    and(/^帖子 "([^"]+)" 的 likeCount 为 (\d+)$/, (postId: string, count: string) => {
      addPost(postId, Number(count));
    });

    // 4. first like
    when(/^用户 "([^"]+)" 调用 likePost\("([^"]+)", "([^"]+)"\)/, async (_user: string, postId: string, username: string) => {
      lastResult = await likePost(postId, username);
    });

    // 5. verify result
    then(/^likePost 返回 \{ liked: (true|false), likeCount: (\d+) \}$/, (liked: string, count: string) => {
      expect(lastResult).toEqual({ liked: liked === 'true', likeCount: Number(count) });
    });

    // 6. verify post count
    and(/^帖子 "([^"]+)" 的 likeCount 为 (\d+)$/, (postId: string, count: string) => {
      expect(getPostCount(postId)).toBe(Number(count));
    });

    // 7. verify like record exists
    and(/^gm_forum_likes 集合中存在 \{ postId: "([^"]+)", username: "([^"]+)" \} 的记录$/, (postId: string, username: string) => {
      expect(getLike(postId, username)).toBeDefined();
    });

    // 8. second like — unlike
    when(/^用户 "([^"]+)" 调用 likePost\("([^"]+)", "([^"]+)"\)/, async (_user: string, postId: string, username: string) => {
      lastResult = await likePost(postId, username);
    });

    // 9. verify result
    then(/^likePost 返回 \{ liked: (true|false), likeCount: (\d+) \}$/, (liked: string, count: string) => {
      expect(lastResult).toEqual({ liked: liked === 'true', likeCount: Number(count) });
    });

    // 10. verify post count
    and(/^帖子 "([^+"]+)" 的 likeCount 为 (\d+)$/, (postId: string, count: string) => {
      expect(getPostCount(postId)).toBe(Number(count));
    });

    // 11. verify no like record
    and(/^gm_forum_likes 集合中不存在 \{ postId: "([^"]+)", username: "([^"]+)" \} 的记录$/, (postId: string, username: string) => {
      expect(getLike(postId, username)).toBeUndefined();
    });

    // 12. third like — re-like
    when(/^用户 "([^"]+)" 调用 likePost\("([^"]+)", "([^"]+)"\)/, async (_user: string, postId: string, username: string) => {
      lastResult = await likePost(postId, username);
    });

    // 13. verify result
    then(/^likePost 返回 \{ liked: (true|false), likeCount: (\d+) \}$/, (liked: string, count: string) => {
      expect(lastResult).toEqual({ liked: liked === 'true', likeCount: Number(count) });
    });

    // 14. verify post count
    and(/^帖子 "([^"]+)" 的 likeCount 为 (\d+)$/, (postId: string, count: string) => {
      expect(getPostCount(postId)).toBe(Number(count));
    });

    // 15. verify exactly 1 like record
    and(/^gm_forum_likes 集合中存在 (\d+) 条 \{ postId: "([^"]+)", username: "([^"]+)" \} 的记录$/, (count: string, postId: string, username: string) => {
      expect(getLikeCount(postId, username)).toBe(Number(count));
    });
  });
});
