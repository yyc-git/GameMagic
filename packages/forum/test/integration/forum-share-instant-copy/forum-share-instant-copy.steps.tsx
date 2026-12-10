// bug-files: packages/forum/src/pages/PostDetailPage.tsx
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App, message } from 'antd';
import { List } from 'immutable';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { createTestStore } from '../../helpers/renderWithProviders';
import { PostDetailPage, buildShareUrl } from '../../../src/pages/PostDetailPage';
import * as ForumService from '../../../src/api/forumService';
import { BASE_PATH } from '../../../src/api/config';
import { setLanguage, t, ForumLanguageKey } from '../../../src/i18n/useForumI18n';
import type { ForumPost } from '../../../src/types';

const feature = loadFeature(
  './test/integration/forum-share-instant-copy/forum-share-instant-copy.feature'
);

jest.setTimeout(10000);

const POST_ID = 'post-share-01';
const AUTHOR = 'postauthor';
const POST: ForumPost = {
  _id: POST_ID,
  title: '分享测试帖',
  content: '正文内容',
  contentPreview: '预览内容',
  authorId: 'author-id-1',
  authorName: AUTHOR,
  tagId: 'tag-1',
  tagName: '讨论',
  isPinned: false,
  isEssence: false,
  bugStatus: null,
  qaStatus: null,
  viewCount: 0,
  commentCount: 0,
  likeCount: 0,
  imageIds: [],
  createdAt: 1700000001,
  updatedAt: 1700000001,
  lastReplyAt: 1700000001,
  contentLang: 'zh'
};

let clipboardWriteText: jest.Mock;
let clipboardShouldFail = false;
let createNotificationSpy: jest.SpyInstance;

function installClipboard(): void {
  clipboardShouldFail = false;
  clipboardWriteText = jest.fn().mockImplementation(() =>
    clipboardShouldFail ? Promise.reject(new Error('denied')) : Promise.resolve()
  );
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboardWriteText }
  });
}

function makeClipboardFail(): void {
  clipboardShouldFail = true;
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: jest.fn(() => false)
  });
}

function restoreClipboard(): void {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: undefined });
}

function expectedShareUrl(): string {
  return buildShareUrl(window.location.origin, BASE_PATH, POST_ID, 'zh');
}

function renderPostDetail(username: string | null): void {
  const store = createTestStore({
    auth: { isLoggedIn: username !== null, username },
    forum: { tags: List(), tagsLoading: false, tagsError: null }
  });
  render(
    <HelmetProvider>
      <App>
        <Provider store={store}>
          <MemoryRouter initialEntries={[`/post/${POST_ID}`]}>
            <Routes>
              <Route path="/post/:postId" element={<PostDetailPage />} />
            </Routes>
          </MemoryRouter>
        </Provider>
      </App>
    </HelmetProvider>
  );
}

async function clickShareButton(): Promise<void> {
  // 用稳定的 className 定位：getByRole + 可访问名匹配会遍历整棵树并计算
  // accessible name（getComputedStyle 打满 antd 注入的 28 张表），用例串行时
  // 会从 1.7s 恶化到 20s+；querySelector 只做 DOM 匹配，事件驱动且开销恒定。
  await waitFor(
    () => expect(document.querySelector('.post-detail-share-btn')).toBeTruthy(),
    { timeout: 1500 }
  );
  fireEvent.click(document.querySelector('.post-detail-share-btn') as Element);
}

async function expectShareModalVisible(): Promise<void> {
  const input = screen.getByDisplayValue(expectedShareUrl());
  // antd Modal 关闭只在关闭动画收尾时把 .ant-modal-wrap / .ant-modal 置 display:none
  // （jsdom 下约 60ms 落地），内容不卸载，所以 findBy* 的 presence 断言在「弹窗被错误
  // 关闭」时仍会绿。先让关闭动画有机会落地，再断言可见，才能证伪。
  const wrap = input.closest('.ant-modal-wrap') as HTMLElement | null;
  expect(wrap).not.toBeNull();
  const deadline = Date.now() + 250;
  while (wrap!.style.display !== 'none' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10));
  }
  expect(wrap!.style.display).not.toBe('none');
}

defineFeature(feature, (test) => {
  beforeEach(() => {
    setLanguage('zh');
    installClipboard();
    sessionStorage.clear();
    jest.spyOn(ForumService, 'getPostById').mockResolvedValue(POST);
    jest
      .spyOn(ForumService, 'getCommentsByPost')
      .mockResolvedValue({ comments: [], total: 0, page: 1, pageSize: 50 });
    jest.spyOn(ForumService, 'hasLiked').mockResolvedValue(false);
    jest.spyOn(ForumService, 'isSubscribed').mockResolvedValue(false);
    jest.spyOn(ForumService, 'incrementPostViewCount').mockResolvedValue(undefined);
    jest.spyOn(ForumService, 'markAsReadByPost').mockResolvedValue(undefined);
    jest.spyOn(ForumService, 'getUnreadCount').mockResolvedValue(0);
    jest.spyOn(ForumService, 'getForumUser').mockResolvedValue(null);
    createNotificationSpy = jest
      .spyOn(ForumService, 'createNotification')
      .mockResolvedValue(null);
  });

  afterEach(() => {
    // antd message 走 Portal 挂在 body 外，跨用例不清理会残留
    message.destroy();
    jest.restoreAllMocks();
    restoreClipboard();
  });

  test('登录用户点击一次分享按钮即复制完整 URL 并提示', ({ given, when, then, and }) => {
    given(/^帖子 "([^"]+)" 存在且作者是 "([^"]+)"$/, (_postId: string, _author: string) => {});
    and(/^用户 "([^"]+)" 已登录$/, (_username: string) => {});
    when(/^用户访问帖子详情页 "([^"]+)"$/, (_postId: string) => {
      renderPostDetail('testuser');
    });
    and(/^点击分享按钮$/, async () => {
      await clickShareButton();
    });
    then(/^剪贴板应收到 buildShareUrl 产出的分享链接$/, async () => {
      await waitFor(() => expect(clipboardWriteText).toHaveBeenCalledWith(expectedShareUrl()), {
        timeout: 500
      });
    });
    and(/^应出现「链接已复制」提示$/, async () => {
      await waitFor(() => expect(screen.getByText(t(ForumLanguageKey.LinkCopied))).toBeTruthy(), {
        timeout: 500
      });
    });
    and(/^分享弹窗应仍然显示$/, async () => {
      await expectShareModalVisible();
    });
  });

  test('剪贴板写入失败时提示失败且不关闭弹窗', ({ given, when, then, and }) => {
    given(/^帖子 "([^"]+)" 存在且作者是 "([^"]+)"$/, (_postId: string, _author: string) => {});
    and(/^用户 "([^"]+)" 已登录$/, (_username: string) => {});
    and(/^剪贴板写入会失败$/, () => {
      makeClipboardFail();
    });
    when(/^用户访问帖子详情页 "([^"]+)"$/, (_postId: string) => {
      renderPostDetail('testuser');
    });
    and(/^点击分享按钮$/, async () => {
      await clickShareButton();
    });
    then(/^应出现「复制失败，请手动选中链接复制」提示$/, async () => {
      await waitFor(
        () => expect(screen.getByText(t(ForumLanguageKey.ShareCopyFailed))).toBeTruthy(),
        { timeout: 500 }
      );
    });
    then(/^应调用 createNotification 且通知类型为 "([^"]+)"$/, async (type: string) => {
      await waitFor(() => expect(createNotificationSpy).toHaveBeenCalled(), { timeout: 500 });
      expect(createNotificationSpy.mock.calls[0][0]).toBe(type);
    });
    and(/^分享弹窗应仍然显示$/, async () => {
      await expectShareModalVisible();
    });
  });

  test('点击分享仍然发送 share_post 通知', ({ given, when, then, and }) => {
    given(/^帖子 "([^"]+)" 存在且作者是 "([^"]+)"$/, (_postId: string, _author: string) => {});
    and(/^用户 "([^"]+)" 已登录$/, (_username: string) => {});
    when(/^用户访问帖子详情页 "([^"]+)"$/, (_postId: string) => {
      renderPostDetail('testuser');
    });
    and(/^点击分享按钮$/, async () => {
      await clickShareButton();
    });
    then(/^应调用 createNotification 且通知类型为 "([^"]+)"$/, async (type: string) => {
      await waitFor(() => expect(createNotificationSpy).toHaveBeenCalled(), { timeout: 500 });
      expect(createNotificationSpy.mock.calls[0][0]).toBe(type);
    });
    and(/^通知目标用户应为 "([^"]+)"$/, (target: string) => {
      expect(createNotificationSpy.mock.calls[0][1]).toBe(target);
    });
    and(/^通知来源用户应为 "([^"]+)"$/, (sender: string) => {
      expect(createNotificationSpy.mock.calls[0][2]).toBe(sender);
    });
  });
});
