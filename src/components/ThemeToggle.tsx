import { useEffect, useState, type ReactNode } from 'react';
import {
  applyThemeToDocument,
  persistTheme,
  readCurrentDocumentTheme,
  readSavedTheme,
  type ThemeMode,
} from '../lib/theme';

const THEME_ITEMS: ReadonlyArray<{
  id: ThemeMode;
  label: string;
  icon: ReactNode;
}> = [
  {
    id: 'light',
    label: 'Light',
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    ),
  },
  {
    id: 'dark',
    label: 'Dark',
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    ),
  },
  {
    id: 'aurora',
    label: 'Aurora',
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
      </svg>
    ),
  },
];

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>(() => readCurrentDocumentTheme());

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    function handleSystemChange(event: MediaQueryListEvent) {
      if (readSavedTheme() !== null) {
        return;
      }
      const nextTheme: ThemeMode = event.matches ? 'dark' : 'light';
      applyThemeToDocument(nextTheme);
      setTheme(nextTheme);
    }

    mediaQuery.addEventListener('change', handleSystemChange);
    return () => mediaQuery.removeEventListener('change', handleSystemChange);
  }, []);

  function handleSelectTheme(nextTheme: ThemeMode) {
    applyThemeToDocument(nextTheme);
    setTheme(nextTheme);
    persistTheme(nextTheme);
  }

  return (
    <div className="theme-segmented" role="radiogroup" aria-label="Color theme">
      {THEME_ITEMS.map((item) => {
        const active = theme === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${item.label} theme`}
            title={`${item.label} theme`}
            className={`theme-seg-btn ${active ? 'is-active' : ''}`}
            onClick={() => handleSelectTheme(item.id)}
          >
            {item.icon}
            <span className="theme-seg-label">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
