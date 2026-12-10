// test-change: F10 测试类型收窄：查询操作符与回调参数改为 QueryOperator/unknown[]，未改既有断言
import { COLLECTION_NAMES as COL } from '../../../src/types';
/**
 * Integration BDD tests: Pinned posts appear on all sort tabs (hot/likes/essence).
 *
 * Mocks CloudBase DB layer with in-memory store and renders the real HomePage
 * component to verify the dual-query + merge behavior for each sort tab.
 *
 * Bug fix: pinned-tabs-dual-query (2026-07-26)
 */
import { defineFeature, loadFeature } from 'jest-cucumber';
import type { QueryOperator } from '../../helpers/fakeStore';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { ConfigProvider, theme as antdTheme, App as AntApp } from 'antd';
import { createTestStore } from '../../helpers/renderWithProviders';
import { HomePage } from '../../../src/pages/HomePage';

// ============================================================
// In-memory DB storage — simulates CloudBase collections
// ============================================================

const stores: Record<string, any[]> = {};

function matchesFilter(item: any, filter: Record<string, unknown>): boolean {
  for (const [key, val] of Object.entries(filter)) {
    if (typeof val === 'object' && val !== null) {
      const op = val as QueryOperator;
      if ('__neq' in op) { if (item[key] === op.__neq) return false; }
      else if ('__gt' in op) { if (!(item[key] > op.__gt)) return false; }
      else if ('__gte' in op) { if (!(item[key] >= op.__gte)) return false; }
      else if ('__lt' in op) { if (!(item[key] < op.__lt)) return false; }
      else if ('__lte' in op) { if (!(item[key] <= op.__lte)) return false; }
      else if ('__in' in op) { if (!op.__in.includes(item[key])) return false; }
      else if ('__nin' in op) { if (op.__nin.includes(item[key])) return false; }
      else if ('__eq' in op) { if (item[key] !== op.__eq) return false; }
      else if (item[key] !== val) return false;
    } else if (item[key] !== val) {
      return false;
    }
  }
  return true;
}

function createQueryChain(collectionName: string) {
  let filters: Record<string, unknown>[] = [];
  let orderField = 'lastReplyAt';
  let orderDir: 'asc' | 'desc' = 'desc';
  let skipCount = 0;
  let limitCount = 20;

  const chain: any = {
    where: (filter: Record<string, unknown>) => {
      filters.push(filter);
      return chain;
    },
    orderBy: (field: string, dir: string) => {
      orderField = field;
      orderDir = dir as 'asc' | 'desc';
      return chain;
    },
    skip: (n: number) => {
      skipCount = n;
      return chain;
    },
    limit: (n: number) => {
      limitCount = n;
      return chain;
    },
    get: () => {
      let items = [...(stores[collectionName] || [])];
      for (const f of filters) {
        items = items.filter((item: any) => matchesFilter(item, f));
      }
      items.sort((a: any, b: any) => {
        const aVal = a[orderField] ?? 0;
        const bVal = b[orderField] ?? 0;
        return orderDir === 'asc' ? aVal - bVal : bVal - aVal;
      });
      const sliced = items.slice(skipCount, skipCount + limitCount);
      return Promise.resolve({ data: sliced });
    },
    count: () => {
      let items = [...(stores[collectionName] || [])];
      for (const f of filters) {
        items = items.filter((item: any) => matchesFilter(item, f));
      }
      return Promise.resolve({ total: items.length });
    },
  };
  return chain;
}

const mockDB = {
  command: {
    eq: (val: unknown) => ({ __eq: val }),
    neq: (val: unknown) => ({ __neq: val }),
    gt: (val: unknown) => ({ __gt: val }),
    gte: (val: unknown) => ({ __gte: val }),
    lt: (val: unknown) => ({ __lt: val }),
    lte: (val: unknown) => ({ __lte: val }),
    in: (vals: unknown[]) => ({ __in: vals }),
    nin: (vals: unknown[]) => ({ __nin: vals }),
  },
  collection: (name: string) => {
    if (!stores[name]) stores[name] = [];
    return createQueryChain(name);
  },
};

jest.mock('../../../src/api/cloudbase', () => ({
  ensureDB: jest.fn(() => Promise.resolve(mockDB)),
  getCurrentUID: jest.fn(() => Promise.resolve('mock-uid')),
  ensureAuthenticated: jest.fn(() => Promise.resolve()),
}));

// ============================================================
// Test helpers — data
// ============================================================

function resetStores(): void {
  Object.keys(stores).forEach(k => delete stores[k]);
}

function addPost(data: {
  _id: string;
  title: string;
  isPinned: boolean;
  isEssence: boolean;
  viewCount: number;
  likeCount: number;
  createdAt: number;
}): void {
  const posts = (stores[COL.forum_posts] = stores[COL.forum_posts] || []);
  posts.push({
    _id: data._id,
    title: data.title,
    content: data.title,
    contentPreview: data.title,
    authorId: 'admin',
    authorName: 'Admin',
    tagId: 't_公告',
    tagName: '公告',
    isPinned: data.isPinned,
    isEssence: data.isEssence,
    bugStatus: null,
    qaStatus: null,
    viewCount: data.viewCount,
    commentCount: 0,
    likeCount: data.likeCount,
    createdAt: data.createdAt,
    updatedAt: data.createdAt + 1000,
    lastReplyAt: data.createdAt,
    imageIds: [],
    commentDisabled: false,
    status: 'normal',
  });
}

function addTag(name: string): void {
  const tags = (stores[COL.forum_tags] = stores[COL.forum_tags] || []);
  if (!tags.find((t: any) => t.name === name)) {
    tags.push({ _id: 't_' + name, name, postCount: 0 });
  }
}

function generateNormalPosts(count: number): void {
  for (let i = 1; i <= count; i++) {
    addPost({
      _id: `n${i}`,
      title: `Normal Post ${i}`,
      isPinned: false,
      isEssence: i <= 5,
      viewCount: 400 - (i - 1) * 20,
      likeCount: 48 - (i - 1) * 2,
      createdAt: 1000 + i * 100,
    });
  }
}

function addPinnedPosts(): void {
  addPost({
    _id: 'pinned1', title: 'Pin A - Hot Post',
    isPinned: true, isEssence: false, viewCount: 1000, likeCount: 5, createdAt: 100,
  });
  addPost({
    _id: 'pinned2', title: 'Pin B - Popular',
    isPinned: true, isEssence: false, viewCount: 500, likeCount: 50, createdAt: 200,
  });
  addPost({
    _id: 'pinned3', title: 'Pin C - Essence',
    isPinned: true, isEssence: true, viewCount: 800, likeCount: 30, createdAt: 300,
  });
}

// ============================================================
// DOM query helpers
// ============================================================

function buildTitleToId(): Record<string, string> {
  const posts = stores[COL.forum_posts] || [];
  const map: Record<string, string> = {};
  for (const p of posts) map[p.title] = p._id;
  return map;
}

function getRenderedPostIdList(): string[] {
  const titleEls = document.querySelectorAll('.post-card-title');
  const titleToId = buildTitleToId();
  return Array.from(titleEls).map(el => titleToId[el.textContent || ''] || '');
}

function getRenderedPostPinnedStatusList(): boolean[] {
  const idList = getRenderedPostIdList();
  const posts = stores[COL.forum_posts] || [];
  return idList.map(id => {
    const post = posts.find((p: any) => p._id === id);
    return post ? post.isPinned : false;
  });
}

function getRenderedPostEssenceStatusList(): boolean[] {
  const idList = getRenderedPostIdList();
  const posts = stores[COL.forum_posts] || [];
  return idList.map(id => {
    const post = posts.find((p: any) => p._id === id);
    return post ? post.isEssence : false;
  });
}

async function waitForPostsToLoad(): Promise<void> {
  await screen.findAllByText(/Pin A - Hot Post|Normal Post 1/);
}

function delay(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

// ============================================================
// Tab labels (Chinese)
// ============================================================
const TAB_LABEL: Record<string, string> = {
  latest: '最新', hot: '热帖', likes: '好评', essence: '精华',
};

// ============================================================
// Custom render for HomePage (with antd App wrapper)
// ============================================================
function renderHomePage(initialRoute: string = '/'): void {
  const reduxStore = createTestStore();
  render(
    <HelmetProvider>
      <ConfigProvider theme={{ algorithm: antdTheme.darkAlgorithm }}>
        <AntApp>
          <Provider store={reduxStore}>
            <MemoryRouter initialEntries={[initialRoute]}>
              <HomePage />
            </MemoryRouter>
          </Provider>
        </AntApp>
      </ConfigProvider>
    </HelmetProvider>,
  );
}

function clickTab(tabKey: string): void {
  const label = TAB_LABEL[tabKey];
  if (!label) throw new Error(`Unknown tab key: ${tabKey}`);
  fireEvent.click(screen.getByText(label));
}

// ============================================================
// Assertion helpers
// ============================================================

function assertFirstNIds(n: number, expectedIds: string[]): void {
  const currentIds = getRenderedPostIdList();
  expect(currentIds.slice(0, n)).toEqual(expectedIds);
}

function assertPinnedBeforeNonPinned(): void {
  const pinned = getRenderedPostPinnedStatusList();
  const firstFalse = pinned.indexOf(false);
  const lastTrue = pinned.lastIndexOf(true);
  if (firstFalse !== -1 && lastTrue !== -1) {
    expect(lastTrue).toBeLessThan(firstFalse);
  }
}

function assertTotalIsNormalOnly(expectedTotal?: number): void {
  const pageSize = 10;
  const total = expectedTotal ?? (stores[COL.forum_posts] || []).filter(
    (p: any) => !p.isPinned,
  ).length;
  // Pagination only renders when total > pageSize
  if (total > pageSize) {
    const totalText = screen.getByText(/共 \d+ 条/);
    const match = totalText.textContent?.match(/共 (\d+) 条/);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBe(total);
  } else {
    // total <= pageSize: no pagination rendered, total is implied correct from query
    const pagination = document.querySelector('.home-page-pagination');
    expect(pagination).toBeNull();
  }
}

// ============================================================
// Step function factories (per scenario callbacks)
// ============================================================

/** Add common Background step definitions (no-ops) for scenarios
 *  that override background data in their own Given/And steps. */
function addBackgroundNoops(ctx: {
  and: (pattern: RegExp | string, fn: (...args: unknown[]) => void) => void;
}): void {
  ctx.and(/^tags "([^"]+)", "([^"]+)" exist$/, () => {});
  ctx.and(/^there are (\d+) pinned posts:$/, () => {});
  ctx.and(
    /^there are (\d+) normal \(non-pinned\) posts with varying viewCount, likeCount, and isEssence values$/,
    () => {},
  );
}

// ============================================================
// Feature definition
// ============================================================

const feature = loadFeature(
  'test/integration/forum-pinned-tabs/forum-pinned-tabs.feature',
);

defineFeature(feature, (test) => {
  beforeEach(() => {
    resetStores();
  });

  // ===================================================================
  // Scenario 1: Hot tab — pinned sorted by viewCount
  // ===================================================================
  test(
    'Hot tab shows pinned posts sorted by viewCount at the top',
    ({ given, and, when, then }) => {
      // Background
      given(/^the forum has pre-populated data$/, () => {
        addTag('公告'); addTag('讨论'); addPinnedPosts(); generateNormalPosts(15);
      });
      and(/^tags "([^"]+)", "([^"]+)" exist$/, (_t1: string, _t2: string) => {});
      and(/^there are (\d+) pinned posts:$/, () => {});
      and(/^there are (\d+) normal \(non-pinned\) posts with varying viewCount, likeCount, and isEssence values$/, () => {});

      // Scenario
      given(/^the user navigates to the homepage$/, () => {
        renderHomePage('/');
      });
      when(/^the user selects the "([^"]+)" tab$/, async (tabKey: string) => {
        await waitForPostsToLoad();
        await delay(100);
        clickTab(tabKey);
        await delay(200);
      });
      then(
        /^the first (\d+) posts in the list should have _id "([^"]+)", "([^"]+)", "([^"]+)" \(in order\)$/,
        (count: string, id1: string, id2: string, id3: string) => {
          assertFirstNIds(Number(count), [id1, id2, id3]);
        },
      );
      and(
        /^the (\d+)(?:st|nd|rd|th) post onwards should all have isPinned false$/,
        (startPos: string) => {
          const pinned = getRenderedPostPinnedStatusList();
          const fromIndex = Number(startPos) - 1;
          for (let i = fromIndex; i < pinned.length; i++) {
            expect(pinned[i]).toBe(false);
          }
        },
      );
      and(/^every post with isPinned true should appear before all posts with isPinned false$/, () => {
        assertPinnedBeforeNonPinned();
      });
      and(/^the total count shown by pagination should NOT include pinned posts$/, () => {
        assertTotalIsNormalOnly();
      });
    },
  );

  // ===================================================================
  // Scenario 2: Likes tab — pinned sorted by likeCount
  // ===================================================================
  test(
    'Likes tab shows pinned posts sorted by likeCount at the top',
    ({ given, and, when, then }) => {
      given(/^the forum has pre-populated data$/, () => {
        addTag('公告'); addTag('讨论'); addPinnedPosts(); generateNormalPosts(15);
      });
      and(/^tags "([^"]+)", "([^"]+)" exist$/, () => {});
      and(/^there are (\d+) pinned posts:$/, () => {});
      and(/^there are (\d+) normal \(non-pinned\) posts with varying viewCount, likeCount, and isEssence values$/, () => {});

      given(/^the user navigates to the homepage$/, () => { renderHomePage('/'); });
      when(/^the user selects the "([^"]+)" tab$/, async (tabKey: string) => {
        await waitForPostsToLoad(); await delay(100); clickTab(tabKey); await delay(200);
      });
      then(/^the first 3 posts in the list should have _id "([^"]+)", "([^"]+)", "([^"]+)" \(in order\)$/, (id1: string, id2: string, id3: string) => {
        assertFirstNIds(3, [id1, id2, id3]);
      });
      and(/^every post with isPinned true should appear before all posts with isPinned false$/, () => {
        assertPinnedBeforeNonPinned();
      });
      and(/^the total count shown by pagination should NOT include pinned posts$/, () => {
        assertTotalIsNormalOnly();
      });
    },
  );

  // ===================================================================
  // Scenario 3: Essence tab — pinned sorted by createdAt
  // ===================================================================
  test(
    'Essence tab shows all pinned posts at top regardless of isEssence status',
    ({ given, and, when, then }) => {
      given(/^the forum has pre-populated data$/, () => {
        addTag('公告'); addTag('讨论'); addPinnedPosts(); generateNormalPosts(15);
      });
      and(/^tags "([^"]+)", "([^"]+)" exist$/, () => {});
      and(/^there are (\d+) pinned posts:$/, () => {});
      and(/^there are (\d+) normal \(non-pinned\) posts with varying viewCount, likeCount, and isEssence values$/, () => {});

      given(/^the user navigates to the homepage$/, () => { renderHomePage('/'); });
      when(/^the user selects the "([^"]+)" tab$/, async (tabKey: string) => {
        await waitForPostsToLoad(); await delay(100); clickTab(tabKey); await delay(200);
      });
      then(/^the first 3 posts in the list should have _id "([^"]+)", "([^"]+)", "([^"]+)" \(in order by createdAt ascending\)$/, (id1: string, id2: string, id3: string) => {
        assertFirstNIds(3, [id1, id2, id3]);
      });
      and(/^every post with isPinned true should appear before all posts with isPinned false$/, () => {
        assertPinnedBeforeNonPinned();
      });
      and(/^posts after the pinned posts should all have isEssence true$/, () => {
        const pinned = getRenderedPostPinnedStatusList();
        const firstFalse = pinned.indexOf(false);
        if (firstFalse === -1) return;
        const essenceList = getRenderedPostEssenceStatusList();
        for (let i = firstFalse; i < essenceList.length; i++) {
          expect(essenceList[i]).toBe(true);
        }
      });
      and(/^the total count shown by pagination should NOT include pinned posts$/, () => {
        // Essence tab normal query returns only 5 normal-essence posts (isPinned=false, isEssence=true)
        assertTotalIsNormalOnly(5);
      });
    },
  );

  // ===================================================================
  // Scenario 4: Dedup
  // ===================================================================
  test(
    'Pinned posts that also satisfy tab filter conditions are not duplicated',
    ({ given, and, when, then }) => {
      given(/^the forum has pre-populated data$/, () => {
        addTag('公告'); addTag('讨论'); addPinnedPosts(); generateNormalPosts(15);
      });
      and(/^tags "([^"]+)", "([^"]+)" exist$/, () => {});
      and(/^there are (\d+) pinned posts:$/, () => {});
      and(/^there are (\d+) normal \(non-pinned\) posts with varying viewCount, likeCount, and isEssence values$/, () => {});

      given(/^the user navigates to the homepage$/, () => { renderHomePage('/'); });
      when(/^the user selects the "([^"]+)" tab$/, async (tabKey: string) => {
        await waitForPostsToLoad(); await delay(100); clickTab(tabKey); await delay(200);
      });
      then(/^none of the pinned posts \(pinned1, pinned2, pinned3\) should appear more than once in the list$/, () => {
        const ids = getRenderedPostIdList();
        for (const id of ['pinned1', 'pinned2', 'pinned3']) {
          expect(ids.filter((x: string) => x === id).length).toBeLessThanOrEqual(1);
        }
      });
      and(/^the post "([^"]+)" \(which is both pinned and essence\) should appear exactly once$/, (id: string) => {
        expect(getRenderedPostIdList().filter((x: string) => x === id).length).toBe(1);
      });
      and(/^the posts "([^"]+)" and "([^"]+)" \(pinned but NOT essence\) should appear exactly once$/, (id1: string, id2: string) => {
        const ids = getRenderedPostIdList();
        expect(ids.filter((x: string) => x === id1).length).toBe(1);
        expect(ids.filter((x: string) => x === id2).length).toBe(1);
      });
    },
  );

  // ===================================================================
  // Scenario 5: Pagination — pinned excluded from count
  // ===================================================================
  test(
    'Pinned posts do not count toward pagination on any tab',
    ({ given, and, when, then }) => {
      // Background (no-ops — scenario overrides data)
      given(/^the forum has pre-populated data$/, () => {});
      and(/^tags "([^"]+)", "([^"]+)" exist$/, () => {});
      and(/^there are (\d+) pinned posts:$/, () => {});
      and(/^there are (\d+) normal \(non-pinned\) posts with varying viewCount, likeCount, and isEssence values$/, () => {});

      // Scenario
      given(/^there are (\d+) pinned posts and (\d+) normal posts$/, (_pinned: string, normal: string) => {
        addTag('公告'); addTag('讨论'); addPinnedPosts();
        generateNormalPosts(Number(normal));
      });
      and(/^the page size is (\d+)$/, () => {
        // pageSize is hard-coded as 10 in HomePage.tsx — no-op
      });
      when(/^the user navigates to the homepage and selects the "([^"]+)" tab$/, async (tabKey: string) => {
        renderHomePage('/?tab=' + tabKey);
        await waitForPostsToLoad();
        await delay(100);
      });
      then(/^the first page should display all (\d+) pinned posts at the top$/, async (_count: string) => {
        await waitForPostsToLoad();
        const ids = getRenderedPostIdList();
        expect(ids.slice(0, 3)).toEqual(['pinned1', 'pinned3', 'pinned2']);
      });
      and(/^the first page should display (\d+) normal posts after the pinned posts$/, (count: string) => {
        const ids = getRenderedPostIdList();
        const afterPinned = ids.slice(3, 3 + Number(count));
        expect(afterPinned.length).toBe(Number(count));
        afterPinned.forEach((id: string) => {
          expect(id).toMatch(/^n\d+$/);
        });
      });
      and(/^the pagination should show (\d+) pages total \(\d+ normal posts \/ \d+ per page\)$/, (_pages: string) => {
        const pageItems = document.querySelectorAll('.ant-pagination-item');
        expect(pageItems.length).toBeGreaterThanOrEqual(2);
      });
      and(/^the pagination should NOT show (\d+) pages$/, (pages: string) => {
        const item = document.querySelector('.ant-pagination-item-' + pages);
        expect(item).toBeNull();
      });
    },
  );

  // ===================================================================
  // Scenario 6: No pinned posts — degrade gracefully
  // ===================================================================
  test(
    'No pinned posts exist — tabs display normally',
    ({ given, and, when, then }) => {
      // Background (no-ops — scenario overrides)
      given(/^the forum has pre-populated data$/, () => {});
      and(/^tags "([^"]+)", "([^"]+)" exist$/, () => {});
      and(/^there are (\d+) pinned posts:$/, () => {});
      and(/^there are (\d+) normal \(non-pinned\) posts with varying viewCount, likeCount, and isEssence values$/, () => {});

      // Scenario
      given(/^there are no pinned posts in the database$/, () => {
        addTag('公告'); addTag('讨论');
        // Do NOT addPinnedPosts()
      });
      and(/^there are (\d+) normal posts$/, (count: string) => {
        generateNormalPosts(Number(count));
      });
      when(/^the user navigates to the homepage and selects the "([^"]+)" tab$/, async (tabKey: string) => {
        renderHomePage('/?tab=' + tabKey);
        await waitForPostsToLoad();
        await delay(100);
      });
      then(/^all posts should have isPinned false$/, () => {
        const pinned = getRenderedPostPinnedStatusList();
        pinned.forEach((p: boolean) => expect(p).toBe(false));
      });
      and(/^the post list should display normally without any pinned section$/, () => {
        const pinnedIcons = document.querySelectorAll('.post-icon-pinned');
        expect(pinnedIcons.length).toBe(0);
      });
      and(/^pagination should work correctly for the normal posts$/, () => {
        const totalText = screen.getByText(/共 \d+ 条/);
        const match = totalText.textContent?.match(/共 (\d+) 条/);
        expect(Number(match![1])).toBe(15);
      });
    },
  );
});
