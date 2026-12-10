// Jest setup — global mocks
jest.mock('react-helmet-async', () => {
    const actual = jest.requireActual('react-helmet-async');
    return {
        ...actual,
        Helmet: actual.Helmet,
        HelmetProvider: actual.HelmetProvider,
    };
});

// Mock window.scrollTo for jsdom
Object.defineProperty(window, 'scrollTo', {
    value: jest.fn(),
    writable: true,
});

// Mock matchMedia for antd responsive
Object.defineProperty(window, 'matchMedia', {
    value: jest.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
    })),
    writable: true,
});
