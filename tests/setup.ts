import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { clearDiagnosticLogs } from '../src/storage/diagnostics';

let clipboardContent = '';
let mockOnline = true;
let mockStandalone = true;

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

const initialStorage = createMemoryStorage();
Object.defineProperty(globalThis, 'localStorage', {
  value: initialStorage,
  configurable: true,
  writable: true,
});
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {
    value: initialStorage,
    configurable: true,
    writable: true,
  });
}

export function setMockClipboardText(text: string): void {
  clipboardContent = text;
}

export function getMockClipboardText(): string {
  return clipboardContent;
}

export function setMockOnline(online: boolean): void {
  mockOnline = online;
}

export function setMockStandalone(standalone: boolean): void {
  mockStandalone = standalone;
}

beforeEach(() => {
  clipboardContent = '';
  mockOnline = true;
  mockStandalone = true;

  const freshStorage = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: freshStorage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, 'localStorage', {
    value: freshStorage,
    configurable: true,
    writable: true,
  });

  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    configurable: true,
    writable: true,
  });

  Object.defineProperty(window.navigator, 'onLine', {
    get: () => mockOnline,
    configurable: true,
  });

  Object.defineProperty(window.navigator, 'clipboard', {
    value: {
      readText: vi.fn(async () => clipboardContent),
      writeText: vi.fn(async (text: string) => {
        clipboardContent = text;
      }),
    },
    configurable: true,
    writable: true,
  });

  Object.defineProperty(window.navigator, 'canShare', {
    value: vi.fn(() => false),
    configurable: true,
    writable: true,
  });

  Object.defineProperty(window.navigator, 'share', {
    value: vi.fn(async () => undefined),
    configurable: true,
    writable: true,
  });

  Object.defineProperty(window, 'matchMedia', {
    value: vi.fn((query: string) => ({
      matches: query.includes('standalone') ? mockStandalone : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  clearDiagnosticLogs();
  vi.restoreAllMocks();
});
