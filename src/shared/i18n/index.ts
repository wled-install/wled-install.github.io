import i18next, { type Resource } from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Lang } from '../config';
import sharedDe from './shared.de.json';
import sharedEn from './shared.en.json';
import sharedRu from './shared.ru.json';
import sharedUa from './shared.ua.json';

/**
 * Language selection (G-11, G-12, G-13):
 *   ?lang=xx in the URL  >  saved choice  >  browser languages  >  English.
 * Initialised synchronously before the first render, so the wrong language never flashes.
 */
export const LANG_KEY = 'wled-lang';

export function detectLanguage(
  supported: readonly Lang[],
  env: { search: string; saved: string | null; browser: readonly string[] },
): Lang {
  const norm = (l: string | null | undefined): Lang | null => {
    if (!l) return null;
    const base = l.toLowerCase().split('-')[0] === 'uk' ? 'ua' : l.toLowerCase().split('-')[0];
    return (supported as readonly string[]).includes(base!) ? (base as Lang) : null;
  };
  const fromUrl = norm(new URLSearchParams(env.search).get('lang'));
  if (fromUrl) return fromUrl;
  const saved = norm(env.saved);
  if (saved) return saved;
  for (const b of env.browser) {
    const n = norm(b);
    if (n) return n;
  }
  return supported.includes('en') ? 'en' : supported[0]!;
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveLanguage(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* private mode: choice is not remembered */
  }
}

export interface I18nOptions {
  /** fixed language, e.g. from the URL path (FAQ); skips detection */
  lng?: Lang;
}

export function initI18n(
  supported: readonly Lang[],
  appResources: Partial<Record<Lang, Record<string, unknown>>>,
  options: I18nOptions = {},
): typeof i18next {
  const lng =
    options.lng ??
    detectLanguage(supported, {
      search: typeof location === 'undefined' ? '' : location.search,
      saved: safeGet(LANG_KEY),
      browser: typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]),
    });
  const shared: Partial<Record<Lang, Record<string, unknown>>> = { de: sharedDe, en: sharedEn, ru: sharedRu, ua: sharedUa };
  const resources: Resource = {};
  for (const l of supported) resources[l] = { translation: { ...(shared[l] ?? sharedEn), ...(appResources[l] ?? {}) } };
  void i18next.use(initReactI18next).init({
    resources,
    lng,
    fallbackLng: 'en',
    supportedLngs: [...supported],
    initAsync: false,
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  if (typeof document !== 'undefined') document.documentElement.lang = lng === 'ua' ? 'uk' : lng;
  i18next.on('languageChanged', (l) => {
    saveLanguage(l as Lang);
    if (typeof document !== 'undefined') document.documentElement.lang = l === 'ua' ? 'uk' : l;
  });
  return i18next;
}
