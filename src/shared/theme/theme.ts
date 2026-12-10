import { useCallback, useEffect, useSyncExternalStore } from 'react';

/** Dark mode (G-07): follows the system, can be overridden, choice is saved. Uses Bootstrap's data-bs-theme. */
export type ThemeChoice = 'light' | 'dark' | 'system';
export const THEME_KEY = 'wled-theme';

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): 'light' | 'dark' {
  return choice === 'system' ? (systemDark ? 'dark' : 'light') : choice;
}

function apply(choice: ThemeChoice): void {
  const dark = typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-bs-theme', resolveTheme(choice, dark));
}

const listeners = new Set<() => void>();
function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Theme choice as an external store: prerendered HTML (FAQ) uses "system", the browser switches to
 * the saved choice right after hydration without a hydration mismatch.
 */
export function useTheme(): [ThemeChoice, (c: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribe, readChoice, () => 'system' as ThemeChoice);
  useEffect(() => {
    apply(choice);
    if (choice !== 'system' || typeof matchMedia === 'undefined') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => apply('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [choice]);
  const set = useCallback((c: ThemeChoice) => {
    try {
      if (c === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, c);
    } catch {
      /* not remembered */
    }
    apply(c);
    listeners.forEach((l) => l());
  }, []);
  return [choice, set];
}

/**
 * Inline script for index.html <head>, so the theme is set before the first paint (no flash).
 * Keep in sync with readChoice/resolveTheme; checked by a unit test.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var c=localStorage.getItem('${THEME_KEY}');var d=c==='dark'||(c!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-bs-theme',d?'dark':'light')}catch(e){}})()`;
