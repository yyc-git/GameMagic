import React from 'react';
import { render, RenderOptions } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { ConfigProvider, theme } from 'antd';
import authReducer from '../../src/store/authSlice';
import forumReducer from '../../src/store/forumSlice';
import notificationsReducer from '../../src/store/notificationSlice';

export function createTestStore(preloadedState?: any) {
    return configureStore({
        reducer: { auth: authReducer, forum: forumReducer, notifications: notificationsReducer } as any,
        preloadedState,
    });
}

export function renderWithProviders(
    ui: React.ReactElement,
    options: { preloadedState?: any; initialRoute?: string; renderOptions?: Omit<RenderOptions, 'wrapper'> } = {}
) {
    const { preloadedState, initialRoute = '/', renderOptions } = options;

    const store = createTestStore(preloadedState);

    const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
        <HelmetProvider>
            <ConfigProvider theme={{ algorithm: theme.darkAlgorithm }}>
                <Provider store={store}>
                    <MemoryRouter initialEntries={[initialRoute]}>
                        {children}
                    </MemoryRouter>
                </Provider>
            </ConfigProvider>
        </HelmetProvider>
    );

    return { store, ...render(ui, { wrapper: Wrapper, ...renderOptions }) };
}
