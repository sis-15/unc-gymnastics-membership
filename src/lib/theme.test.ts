import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_MODES,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  isThemeMode,
  persistTheme,
  readCurrentDocumentTheme,
  readSavedTheme,
  resolveInitialTheme,
} from './theme';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function createFakeRoot(initialTheme?: string) {
  const classes = new Set<string>();
  const attributes = new Map<string, string>();
  if (initialTheme) {
    attributes.set('data-theme', initialTheme);
  }
  const style: Record<string, string> = {};

  return {
    style,
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      attributes.set(name, value);
    },
    classList: {
      toggle: (token: string, force?: boolean) => {
        if (force === undefined) {
          if (classes.has(token)) classes.delete(token);
          else classes.add(token);
        } else if (force) {
          classes.add(token);
        } else {
          classes.delete(token);
        }
        return classes.has(token);
      },
      contains: (token: string) => classes.has(token),
    },
  } as unknown as HTMLElement;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('theme helpers', () => {
  it('recognizes all three supported themes', () => {
    expect(THEME_MODES).toEqual(['light', 'dark', 'aurora']);
    expect(isThemeMode('light')).toBe(true);
    expect(isThemeMode('dark')).toBe(true);
    expect(isThemeMode('aurora')).toBe(true);
    expect(isThemeMode('midnight')).toBe(false);
    expect(isThemeMode(null)).toBe(false);
  });

  it('resolves saved theme or falls back to system preference', () => {
    expect(resolveInitialTheme('light', true)).toBe('light');
    expect(resolveInitialTheme('dark', false)).toBe('dark');
    expect(resolveInitialTheme('aurora', false)).toBe('aurora');
    expect(resolveInitialTheme('aurora', true)).toBe('aurora');
    expect(resolveInitialTheme(null, true)).toBe('dark');
    expect(resolveInitialTheme(null, false)).toBe('light');
    expect(resolveInitialTheme('invalid', true)).toBe('dark');
    expect(resolveInitialTheme(undefined, false)).toBe('light');
  });

  it('reads and persists themes via localStorage', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);

    expect(readSavedTheme()).toBeNull();
    persistTheme('aurora');
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('aurora');
    expect(readSavedTheme()).toBe('aurora');

    storage.setItem(THEME_STORAGE_KEY, 'unknown');
    expect(readSavedTheme()).toBeNull();
  });

  it('applies light, dark, and aurora attributes and dark class cleanly', () => {
    const root = createFakeRoot();

    applyThemeToDocument('aurora', root);
    expect(root.getAttribute('data-theme')).toBe('aurora');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');
    expect(readCurrentDocumentTheme(root)).toBe('aurora');

    applyThemeToDocument('dark', root);
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');
    expect(readCurrentDocumentTheme(root)).toBe('dark');

    applyThemeToDocument('light', root);
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.colorScheme).toBe('light');
    expect(readCurrentDocumentTheme(root)).toBe('light');
  });
});
