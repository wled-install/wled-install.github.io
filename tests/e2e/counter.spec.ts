import { expect, test, type Page } from '@playwright/test';
import { basePath } from '../../src/shared/basePath';
import { COUNTER_URL } from '../../src/shared/counterBoot';

// Visitor counter (G-23, variant 3) on the production build: runs the real counting path. The
// counter normally stays off in automated browsers, so navigator.webdriver is set to false here and
// the counter URL is answered locally (no request leaves the machine).
const BASE = basePath(process.env.BASE_PATH);

async function counterHits(page: Page): Promise<() => number> {
  let hits = 0;
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  await page.route(COUNTER_URL, (route) => {
    hits++;
    return route.fulfill({ status: 200, body: '{"status":"OK"}' });
  });
  return () => hits;
}

async function settled(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
}

test.describe('visitor counter (G-23)', () => {
  test.skip(BASE !== '/', 'Previews zählen nicht; geprüft im Test unten');

  test('counts a fresh visit from outside once, not on reload or back/forward', async ({ page }) => {
    const hits = await counterHits(page);
    await page.goto('./?lang=de', { referer: 'https://www.google.com/' });
    await expect.poll(hits).toBe(1);
    await page.reload();
    await settled(page);
    await page.goto('about:blank');
    await page.goBack();
    await settled(page);
    expect(hits()).toBe(1);
  });

  test('counts a visit without referrer', async ({ page }) => {
    const hits = await counterHits(page);
    await page.goto('./?lang=en');
    await expect.poll(hits).toBe(1);
  });

  test('does not count a load coming from another page of the same site', async ({ page, baseURL }) => {
    const hits = await counterHits(page);
    await page.goto('./?lang=de', { referer: new URL('./other.html', baseURL).href });
    await settled(page);
    expect(hits()).toBe(0);
  });
});

test('previews never count (G-39)', async ({ page }) => {
  test.skip(BASE === '/', 'nur mit BASE_PATH (npm run e2e:base)');
  const hits = await counterHits(page);
  await page.goto('./?lang=de', { referer: 'https://www.google.com/' });
  await settled(page);
  expect(hits()).toBe(0);
});

// Install: oldmethod.html forwards right away and counts with the boot script
test('oldmethod.html counts once, the start page does not count again (G-23)', async ({ page }) => {
  test.skip(BASE !== '/', 'Previews zählen nicht');
  const hits = await counterHits(page);
  await page.goto('./oldmethod.html', { referer: 'https://forum.example/' });
  await expect(page).toHaveURL(/\/$|\/index\.html$/);
  await settled(page);
  expect(hits()).toBe(1);
});
