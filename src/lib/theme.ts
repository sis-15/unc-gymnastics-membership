export type ThemeMode = 'light' | 'dark' | 'aurora';

export const THEME_MODES: readonly ThemeMode[] = ['light', 'dark', 'aurora'];

export const THEME_STORAGE_KEY = 'theme';

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'aurora';
}

/**
 * Resolves the initial theme from saved storage, falling back to system
 * preference (`dark` vs `light`) when no valid preference is saved.
 */
export function resolveInitialTheme(
  savedTheme: string | null | undefined,
  prefersDark: boolean,
): ThemeMode {
  if (isThemeMode(savedTheme)) {
    return savedTheme;
  }
  return prefersDark ? 'dark' : 'light';
}

export function readSavedTheme(): ThemeMode | null {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeMode(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function persistTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function readCurrentDocumentTheme(
  root: HTMLElement = document.documentElement,
): ThemeMode {
  const attr = root.getAttribute('data-theme');
  if (isThemeMode(attr)) {
    return attr;
  }
  return root.classList.contains('dark') ? 'dark' : 'light';
}

export function applyThemeToDocument(
  theme: ThemeMode,
  root: HTMLElement = document.documentElement,
): void {
  root.setAttribute('data-theme', theme);
  const isDarkSurface = theme === 'dark' || theme === 'aurora';
  root.classList.toggle('dark', isDarkSurface);
  root.style.colorScheme = isDarkSurface ? 'dark' : 'light';
}
