import { expect, test } from '@playwright/test';
import { basePath } from '../../src/shared/basePath';

// Runs only via `npm run e2e:base` (G-39): the site built for a preview under "/<repo>/".
const BASE = basePath(process.env.BASE_PATH);
test.skip(BASE === '/', 'nur mit BASE_PATH (npm run e2e:base)');

function watch(page: import('@playwright/test').Page) {
  const outside: string[] = [];
  const failed: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname === 'localhost' && !u.pathname.startsWith(BASE)) outside.push(u.pathname);
  });
  page.on('response', (r) => {
    if (new URL(r.url()).hostname === 'localhost' && r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
  });
  return { outside, failed };
}

test('preview build works under its base path and is not indexed', async ({ page }) => {
  const w = watch(page);
  await page.goto(BASE);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(w.outside, 'Anfragen außerhalb des Basispfads').toEqual([]);
  expect(w.failed, 'fehlgeschlagene Anfragen').toEqual([]);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const icon = await page.locator('link[rel="icon"]').getAttribute('href');
  expect(icon?.startsWith(BASE) || icon?.startsWith('data:')).toBe(true);
});

test('firmware parts, license PDF and carousel are served below the base path', async ({ page }) => {
  const w = watch(page);
  await page.goto(`${BASE}?lang=en`);
  await page.getByRole('button', { name: /^ESP32-S3/ }).click();
  await page.getByRole('button', { name: /WLED \(official\)/ }).click();
  await page.getByRole('button', { name: /^0\.15\.3/ }).click();
  await page.getByRole('radio').nth(2).check();
  const manifestUrl = await page.locator('esp-web-install-button').getAttribute('manifest');
  const manifest = await page.evaluate(async (u) => (await fetch(u!)).json(), manifestUrl);
  for (const part of manifest.builds[0].parts as { path: string }[]) {
    expect(new URL(part.path).pathname.startsWith(`${BASE}fw/`), part.path).toBe(true);
    const r = await page.request.get(part.path);
    expect(r.ok(), part.path).toBe(true);
  }
  expect((await page.request.get(`${BASE}WLED_Software_Lizenzen.pdf`)).ok()).toBe(true);
  const old = await page.request.get(`${BASE}oldmethod.html`);
  expect(old.ok()).toBe(true);
  expect(await old.text(), 'previews are not counted (G-39)').not.toContain('__wledVisitCounted');
  await page.waitForLoadState('networkidle');
  expect(w.outside, 'Anfragen außerhalb des Basispfads').toEqual([]);
  expect(w.failed, 'fehlgeschlagene Anfragen').toEqual([]);
});
