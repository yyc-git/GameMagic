// test-change: F10 测试类型收窄：seed overrides 具体化、比较操作符去 as any，未改既有断言
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests for Forum Post sortScore field.
 *
 * Tests that sortScore is correctly computed on create and update,
 * and that getPostList uses sortScore for priority ordering.
 *
 * Note: shares mockDB/ stores with other test files via jest.mock caching.
 * Each scenario uses its own unique tagId to isolate from leftover data.
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import { resolve } from 'path';

// ============================================================
// CloudBase DB Mock — in-memory stores simulating TDS behavior
// ============================================================

const stores: Record<string, any[]> = {};
let idCounter = 1;

function isInc(val: unknown): val is { __inc: number } {
  return typeof val === 'object' && val !== null && '__inc' in (val as Record<string, unknown>);
}
function isRemove(val: unknown): val is { __remove: true } {
  return typeof val === 'object' && val !== null && '__remove' in (val as Record<string, unknown>);
}

function matchesFilter(item: any, filter: Record<string, unknown>): boolean {
  for (const [key, val] of Object.entries(filter)) {
    if (typeof val === 'object' && val !== null) {
      const objVal = val as Record<string, unknown>;
      if ('__neq' in objVal) {
        if (item[key] === objVal.__neq) return false;
      } else if ('__eq' in objVal) {
        // eq(undefined) checks field doesn't exist
        if (objVal.__eq === undefined || objVal.__eq === null) {
          if (item[key] !== undefined && item[key] !== null) return false;
        } else if (item[key] !== objVal.__eq) {
          return false;
        }
      } else if ('__and' in objVal) {
        // All sub-conditions must match against item[key]
        const conditions = objVal.__and as Array<Record<string, unknown>>;
        for (const cond of conditions) {
          if ('__neq' in cond) {
            if (item[key] === cond.__neq) return false;
          } else if ('__eq' in cond) {
            if (cond.__eq === undefined || cond.__eq === null) {
              if (item[key] !== undefined && item[key] !== null) return false;
            } else if (item[key] !== cond.__eq) {
              return false;
            }
          }
        }
      } else if ('__in' in objVal) {
        if (!(objVal.__in as unknown[]).includes(item[key])) return false;
      } else if ('__nin' in objVal) {
        if ((objVal.__nin as unknown[]).includes(item[key])) return false;
      } else if ('__gt' in objVal) {
        if (!(item[key] > (objVal.__gt as string | number))) return false;
      } else if ('__gte' in objVal) {
        if (!(item[key] >= (objVal.__gte as string | number))) return false;
      } else if ('__lt' in objVal) {
        if (!(item[key] < (objVal.__lt as string | number))) return false;
      } else if ('__lte' in objVal) {
        if (!(item[key] <= (objVal.__lte as string | number))) return false;
      } else {
        // Plain object — compare by value
        if (!matchesFilter(item, val as Record<string, unknown>)) return false;
      }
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
            col[idx][key] = val;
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

function makeQueryChain(collectionName: string) {
  const filters: Record<string, unknown>[] = [];
  let _orderField: string | null = null;
  let _orderDir: string = 'desc';
  let _skip: number = 0;
  let _limit: number | null = null;

  const chain: any = {
    where: (filter: Record<string, unknown>) => {
      filters.push(filter);
      return chain;
    },
    orderBy: (field: string, dir: string) => {
      _orderField = field;
      _orderDir = dir;
      return chain;
    },
    skip: (n: number) => {
      _skip = n;
      return chain;
    },
    limit: (n: number) => {
      _limit = n;
      return chain;
    },
    get: () => {
      let items = [...(stores[collectionName] || [])];
      for (const f of filters) items = items.filter(item => matchesFilter(item, f));
      if (_orderField) {
        items.sort((a: any, b: any) => {
          const aVal = a[_orderField!] ?? 0;
          const bVal = b[_orderField!] ?? 0;
          if (_orderDir === 'desc') return bVal - aVal;
          return aVal - bVal;
        });
      }
      if (_skip > 0) items = items.slice(_skip);
      if (_limit !== null) items = items.slice(0, _limit);
      return Promise.resolve({ data: items });
    },
    count: () => {
      let items = [...(stores[collectionName] || [])];
      for (const f of filters) items = items.filter(item => matchesFilter(item, f));
      return Promise.resolve({ total: items.length });
    },
    add: (data: any) => {
      const _id = String(idCounter++);
      stores[collectionName] = stores[collectionName] || [];
      stores[collectionName].push({ ...data, _id });
      return Promise.resolve({ id: _id });
    },
  };
  return chain;
}

const mockDB = {
  command: {
    inc: (n: number) => ({ __inc: n }),
    remove: () => ({ __remove: true } as const),
    neq: (val: unknown) => ({ __neq: val }),
    eq: (val: unknown) => ({ __eq: val }),
    and: (...args: unknown[]) => ({ __and: args }),
    in: (vals: unknown[]) => ({ __in: vals }),
    nin: (vals: unknown[]) => ({ __nin: vals }),
    gt: (val: unknown) => ({ __gt: val }),
    gte: (val: unknown) => ({ __gte: val }),
    lt: (val: unknown) => ({ __lt: val }),
    lte: (val: unknown) => ({ __lte: val }),
  },
  collection: (name: string) => {
    if (!stores[name]) stores[name] = [];
    const col = stores[name];
    return {
      add: (data: any) => {
        const _id = String(idCounter++);
        col.push({ ...data, _id });
        return Promise.resolve({ id: _id });
      },
      doc: (id: string) => makeDocRef(name, id),
      where: (filter: Record<string, unknown>) => {
        const chain = makeQueryChain(name);
        chain.where(filter);
        return chain;
      },
      orderBy: (field: string, dir: string) => {
        const chain = makeQueryChain(name);
        chain.orderBy(field, dir);
        return chain;
      },
      skip: (n: number) => {
        const chain = makeQueryChain(name);
        chain.skip(n);
        return chain;
      },
      limit: (n: number) => {
        const chain = makeQueryChain(name);
        chain.limit(n);
        return chain;
      },
      get: () => {
        return Promise.resolve({ data: [...col] });
      },
      count: () => {
        return Promise.resolve({ total: col.length });
      },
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

import { ensureDB } from '../../../src/api/cloudbase';
import * as ForumService from '../../../src/api/forumService';
import type { ForumPost, SuggestionStatus } from '../../../src/types';

// ============================================================
// Test helpers
// ============================================================

function resetStores(): void {
  Object.keys(stores).forEach(k => delete stores[k]);
  idCounter = 1;
}

/** Compute expected sortScore (must match implementation) */
function computeSortScore(priority: string | undefined | null, createdAt: number): number {
  const priorityWeight: Record<string, number> = { high: 3, medium: 2, low: 1 };
  const weight = priority ? (priorityWeight[priority] || 0) : 0;
  return weight * 10000000000000 + createdAt;
}

// Seed tags used across scenarios
const TAG_BUG_SORT: any = { _id: 't_bug_sort_test', name: 'bug', color: '#be5046', description: 'Bug sort test', sortOrder: 5, postCount: 0 };
const TAG_SUGGESTION_SORT: any = { _id: 't_suggestion_sort_test', name: '建议', color: '#d19a66', description: '建议 sort test', sortOrder: 4, postCount: 0 };

const feature = loadFeature(resolve(__dirname, 'forum-priority-sort.feature'));

/**
 * 批量排序用例直接写帖子存储，避免走 createPost 的「同作者 10 分钟 2 帖」限流。
 * sortScore 口径与实现一致：priorityWeight * 1e13 + createdAt。
 */
interface PriorityPostOverrides {
    createdAt?: number;
    priority?: string;
    [key: string]: unknown;
}

function seedPriorityPost(overrides: PriorityPostOverrides): Record<string, unknown> {
    const createdAt = overrides.createdAt ?? Date.now();
    const priority = overrides.priority ?? 'low';
    const weight = priority ? ({ high: 3, medium: 2, low: 1 } as Record<string, number>)[priority] || 0 : 0;
    const post = {
        _id: `seed_${idCounter++}`,
        title: 'Seed Post',
        content: 'seed',
        contentPreview: 'seed',
        authorId: 'uid_admin',
        authorName: 'admin',
        tagId: TAG_BUG_SORT._id,
        tagName: 'bug',
        isPinned: false,
        isEssence: false,
        bugStatus: null,
        qaStatus: null,
        suggestionStatus: null,
        helpStatus: null,
        viewCount: 0,
        commentCount: 0,
        likeCount: 0,
        imageIds: [],
        createdAt,
        updatedAt: createdAt,
        lastReplyAt: createdAt,
        priority,
        sortScore: weight * 10000000000000 + createdAt,
        ...overrides,
    };
    (stores[COL.forum_posts] = stores[COL.forum_posts] || []).push(post);
    return post;
}

defineFeature(feature, (test) => {
    beforeEach(async () => {
        resetStores();
        // Seed tags directly into the mock store to preserve their predefined _id values.
        // Using the mock's add() would auto-generate _id, breaking getTagById lookups.
        stores[COL.forum_tags] = [
            { ...TAG_BUG_SORT, _id: TAG_BUG_SORT._id },
            { ...TAG_SUGGESTION_SORT, _id: TAG_SUGGESTION_SORT._id },
        ];
    });

    // ===================================================================
    // Scenario 1: Create post sets sortScore correctly
    // ===================================================================
    test('Create post sets sortScore correctly', ({ given, when, then }) => {
        let createdPost: any = null;

        given(/^the forum has tag "([^"]+)"$/, () => {
            // Tag is pre-defined in beforeEach
        });

        when(/^I create a forum post with priority "([^"]+)" and tag "([^"]+)"$/, async (priority: string, tagName: string) => {
            const tagId = tagName === 'bug' ? TAG_BUG_SORT._id! : TAG_SUGGESTION_SORT._id!;
            createdPost = await ForumService.createPost({
                title: 'sortScore Test Post',
                content: 'Testing sortScore',
                tagId,
                priority: priority as 'low' | 'medium' | 'high',
                contentType: 'markdown',
            }, 'admin');
        });

        then(/^the post should have correct sortScore based on its priority$/, () => {
            expect(createdPost).not.toBeNull();
            const weight = createdPost.priority ? ({ high: 3, medium: 2, low: 1 }[createdPost.priority] || 0) : 0;
            const expected = weight * 10000000000000 + (createdPost.createdAt || 0);
            expect(createdPost.sortScore).toBe(expected);
        });
    });

    // ===================================================================
    // Scenario 2: Posts sorted by sortScore for priority tags
    // ===================================================================
    test('Posts sorted by sortScore for priority tags', ({ given, when, then }) => {
        let postList: any = null;

        given(/^posts with different priorities exist in tag "([^"]+)"$/, async (tagName: string) => {
            const base = Date.now();
            seedPriorityPost({ title: 'Low Pri', priority: 'low', createdAt: base + 1 });
            seedPriorityPost({ title: 'High Pri', priority: 'high', createdAt: base + 2 });
            seedPriorityPost({ title: 'Medium Pri', priority: 'medium', createdAt: base + 3 });
        });

        when(/^I query posts with tag "([^"]+)"$/, async (tagName: string) => {
            postList = await ForumService.getPostList({ tagId: TAG_BUG_SORT._id!, tagName: 'bug', orderBy: 'sortScore', orderDir: 'desc', pageSize: 50 });
        });

        then(/^posts should be ordered by sortScore descending \(high first\)$/, () => {
            expect(postList).not.toBeNull();
            expect(postList.posts.length).toBeGreaterThanOrEqual(3);
            const scores = postList.posts.map((p: any) => p.sortScore);
            for (let i = 1; i < scores.length; i++) {
                expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
            }
            expect(postList.posts[0].priority).toBe('high');
            expect(postList.posts[postList.posts.length - 1].priority).toBe('low');
        });
    });

    // ===================================================================
    // Scenario 3: Update post priority updates sortScore
    // ===================================================================
    test('Update post priority updates sortScore', ({ given, when, then }) => {
        let postId: string = '';
        let updatedPost: any = null;

        given(/^a forum post exists with priority "([^"]+)"$/, async (priority: string) => {
            const post = await ForumService.createPost({
                title: 'Update sortScore Test',
                content: 'Testing update sortScore',
                tagId: TAG_BUG_SORT._id!,
                priority: priority as 'low' | 'medium' | 'high',
                contentType: 'markdown',
            }, 'admin');
            postId = post._id!;
        });

        when(/^I update the post priority to "([^"]+)"$/, async (priority: string) => {
            updatedPost = await ForumService.updatePost(postId, {
                priority: priority as 'low' | 'medium' | 'high',
            }, 'admin');
        });

        then(/^the post sortScore should reflect the new priority$/, () => {
            expect(updatedPost).not.toBeNull();
            const weight = updatedPost.priority ? ({ high: 3, medium: 2, low: 1 }[updatedPost.priority] || 0) : 0;
            const expected = weight * 10000000000000 + (updatedPost.createdAt || 0);
            expect(updatedPost.sortScore).toBe(expected);
            expect(updatedPost.priority).toBe('high');
        });
    });

    // ===================================================================
    // Scenario 4: Sort persists across pagination (25+ posts)
    // ===================================================================
    test('Sort persists across pagination', ({ given, when, then }) => {
        let page1: any = null;
        let page2: any = null;

        given(/^25 or more posts with mixed priorities exist in tag "([^"]+)"$/, async (tagName: string) => {
            // Seed 27 posts: 9 high, 9 medium, 9 low
            const base = Date.now();
            for (let i = 0; i < 9; i++) {
                seedPriorityPost({ title: `High Pri ${i}`, priority: 'high', createdAt: base + i * 3 + 3 });
                seedPriorityPost({ title: `Medium Pri ${i}`, priority: 'medium', createdAt: base + i * 3 + 2 });
                seedPriorityPost({ title: `Low Pri ${i}`, priority: 'low', createdAt: base + i * 3 + 1 });
            }
        });

        when(/^I query page 1 and page 2 of posts with tag "([^"]+)"$/, async (tagName: string) => {
            page1 = await ForumService.getPostList({ tagId: TAG_BUG_SORT._id!, tagName: 'bug', orderBy: 'sortScore', orderDir: 'desc', page: 1, pageSize: 20 });
            page2 = await ForumService.getPostList({ tagId: TAG_BUG_SORT._id!, tagName: 'bug', orderBy: 'sortScore', orderDir: 'desc', page: 2, pageSize: 20 });
        });

        then(/^each page should be sorted by sortScore descending and pagination should have no overlap$/, () => {
            expect(page1).not.toBeNull();
            expect(page2).not.toBeNull();

            // Page: 27 total posts, 20 per page → page1 has 20, page2 has 7
            expect(page1.posts.length).toBe(20);
            expect(page2.posts.length).toBe(7);

            // Verify page1 is sorted descending
            const scores1 = page1.posts.map((p: any) => p.sortScore);
            for (let i = 1; i < scores1.length; i++) {
                expect(scores1[i]).toBeLessThanOrEqual(scores1[i - 1]);
            }

            // Verify page2 is sorted descending
            const scores2 = page2.posts.map((p: any) => p.sortScore);
            for (let i = 1; i < scores2.length; i++) {
                expect(scores2[i]).toBeLessThanOrEqual(scores2[i - 1]);
            }

            // Verify no overlap: all scores in page2 should be ≤ last score of page1
            expect(scores2[0]).toBeLessThanOrEqual(scores1[scores1.length - 1]);

            // Verify page1 has all high priority first
            expect(page1.posts[0].priority).toBe('high');

            // Collect all IDs to verify no overlap
            const ids1 = new Set(page1.posts.map((p: any) => p._id));
            const ids2 = new Set(page2.posts.map((p: any) => p._id));
            for (const id of ids2) {
                expect(ids1.has(id)).toBe(false);
            }

            // Verify total
            expect(page1.total).toBe(27);
        });
    });

    // ===================================================================
    // Scenario 5: Sort works with bugStatus filter
    // ===================================================================
    test('Sort works with bugStatus filter', ({ given, when, then }) => {
        let result: any = null;

        given(/^posts with mixed priorities and different (.*)Statuses exist in tag "bug"$/, async () => {
            // Seed 6 posts: high/open, medium/open, low/open, high/closed, medium/closed, low/closed
            const statuses = ['open', 'closed'] as const;
            const priorities = ['high', 'medium', 'low'] as const;
            const base = Date.now();
            let index = 0;
            for (const status of statuses) {
                for (const pri of priorities) {
                    index += 1;
                    seedPriorityPost({
                        title: `${pri}/${status} Bug`,
                        priority: pri,
                        bugStatus: status,
                        createdAt: base + index,
                    });
                }
            }
        });

        when(/^I query posts with tag "(.*)" and bugStatus "(.*)"$/, async (_tagName: string, status: string) => {
            result = await ForumService.getPostList({ tagId: TAG_BUG_SORT._id!, tagName: 'bug', bugStatus: 'open', orderBy: 'sortScore', orderDir: 'desc', pageSize: 20 });
        });

        then(/^results should be sorted by sortScore descending and only show "(.*)" posts$/, (expectedStatus: string) => {
            expect(result).not.toBeNull();
            expect(result.posts.length).toBe(3);
            for (const p of result.posts) {
                expect(p.bugStatus).toBe('open');
            }
            const scores = result.posts.map((p: any) => p.sortScore);
            for (let i = 1; i < scores.length; i++) {
                expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
            }
            expect(result.posts[0].priority).toBe('high');
        });
    });

    // ===================================================================
    // Scenario 6: Sort works with suggestionStatus filter
    // ===================================================================
    test('Sort works with suggestionStatus filter', ({ given, when, then }) => {
        let result: any = null;

        given(/^posts with mixed priorities and different suggestionStatuses exist in tag "([^"]+)"$/, async (tagName: string) => {
            // Seed 9 posts: 3 priorities × 3 suggestion statuses
            const statuses = ['adopted', 'not-adopted', 'rejected'] as const;
            const priorities = ['high', 'medium', 'low'] as const;
            const base = Date.now();
            let index = 0;
            for (const status of statuses) {
                for (const pri of priorities) {
                    index += 1;
                    seedPriorityPost({
                        title: `${pri}/${status} Suggestion`,
                        priority: pri,
                        suggestionStatus: status,
                        tagId: TAG_SUGGESTION_SORT._id,
                        tagName: '建议',
                        createdAt: base + index,
                    });
                }
            }
        });

        when(/^I query posts with tag "([^"]+)" and suggestionStatus "([^"]+)"$/, async (tagName: string, status: string) => {
            result = await ForumService.getPostList({ tagId: TAG_SUGGESTION_SORT._id!, tagName: '建议', suggestionStatus: status as SuggestionStatus, orderBy: 'sortScore', orderDir: 'desc', pageSize: 20 });
        });

        then(/^results should be sorted by sortScore descending and only show "([^"]+)" posts$/, async (status: string) => {
            expect(result).not.toBeNull();
            expect(result.posts.length).toBe(3);
            // Verify all posts have the expected suggestionStatus
            for (const p of result.posts) {
                expect(p.suggestionStatus).toBe(status);
            }
            // Verify sorted by sortScore descending
            const scores = result.posts.map((p: any) => p.sortScore);
            for (let i = 1; i < scores.length; i++) {
                expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
            }
            // high priority should come first
            expect(result.posts[0].priority).toBe('high');
        });
    });
});
