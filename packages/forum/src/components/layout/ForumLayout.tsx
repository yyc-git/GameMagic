import React from 'react';
import { Outlet } from 'react-router-dom';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

export function ForumLayout() {
    return (
        <div className="forum-app">
            <Header />
            <main className="forum-container">
                <div className="forum-layout">
                    <div className="forum-content-area">
                        <Outlet />
                    </div>
                    <div className="forum-sidebar">
                        <Sidebar />
                    </div>
                </div>
            </main>
        </div>
    );
}
