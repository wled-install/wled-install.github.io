/**
 * Visitor counter (G-23): one request per visit, no cookies and nothing stored on the device
 * (§ 25 TDDDG, docs/rechtstexte-pruefung.md 5.2 variant A). A visit is a page load that is neither a
 * reload nor back/forward navigation and that does not come from another page of the same site
 * (variant 3, owner 2026-12-06; Wiring counts the same way). Prerendered pages count only once shown.
 * Pages that forward right away count with COUNTER_BOOT_SCRIPT (counterBoot.ts) instead. The
 * server's rate limit catches quick repeats. Never runs in development, tests or automated browsers
 * (navigator.webdriver), so CI and Playwright do not count, and not in previews under a base path
 * (G-39): the counter only accepts the production hosts anyway.
 */
import { isPreview } from './basePath';
import { COUNTER_FLAG, COUNTER_URL } from './counterBoot';

export { COUNTER_URL };
/** flag the legacy sites and earlier versions stored; removed so nothing stays on the device */
export const LEGACY_COUNTER_KEY = 'visit_counted';

export function shouldCount(env: { dev: boolean; mode: string; webdriver: boolean; preview?: boolean }): boolean {
  return !env.dev && env.mode !== 'test' && !env.webdriver && !env.preview;
}

/**
 * True when this page load starts a visit: a fresh navigation (not reload or back/forward) whose
 * referrer is not this site. Browsers without Navigation Timing count as fresh. A prerendered page
 * (type 'prerender' in older browsers, 'navigate' in current ones) counts once shown, see countVisit.
 */
export function isNewVisit(load: { navigationType?: string | undefined; referrer: string; host: string }): boolean {
  const type = load.navigationType;
  if (type !== undefined && type !== 'navigate' && type !== 'prerender') return false;
  if (!load.referrer) return true;
  try {
    return new URL(load.referrer).host !== load.host;
  } catch {
    return true;
  }
}

type CounterWindow = Window & { [COUNTER_FLAG]?: number };

export function countVisit(): void {
  try {
    localStorage.removeItem(LEGACY_COUNTER_KEY);
  } catch {
    /* storage blocked: nothing to clean up */
  }
  const w = window as CounterWindow;
  if (w[COUNTER_FLAG]) return; // already decided for this page load (here or by COUNTER_BOOT_SCRIPT)
  w[COUNTER_FLAG] = 1;
  const preview = isPreview(import.meta.env.BASE_URL);
  if (!shouldCount({ dev: import.meta.env.DEV, mode: import.meta.env.MODE, webdriver: navigator.webdriver === true, preview })) return;
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (!isNewVisit({ navigationType: nav?.type, referrer: document.referrer, host: location.host })) return;
  const send = () => void fetch(COUNTER_URL, { method: 'GET', mode: 'no-cors', keepalive: true }).catch(() => undefined);
  const doc = document as Document & { prerendering?: boolean };
  if (doc.prerendering) document.addEventListener('prerenderingchange', send, { once: true });
  else send();
}
