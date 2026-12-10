import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.scss';
import { store } from './store';
import * as ForumService from './api/forumService';
import { ensureDB } from './api/cloudbase';

// Expose store and service for E2E testing
(window as any).__FORUM_STORE__ = store;
(window as any).__FORUM_SERVICE__ = ForumService;
(window as any).__ENSURE_DB__ = ensureDB;

const container = document.getElementById('root');
if (container) {
    const root = createRoot(container);
    root.render(<App />);
}
