import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import index from '../../data/firmware-index.json' with { type: 'json' };
import { COUNTER_BOOT_SCRIPT } from '../../src/shared/counterBoot';

const FIRMWARE_COUNT = Object.keys(index.firmwares).length;

async function seriousA11y(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  return axe.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

for (const lang of ['de', 'en'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`start page ${lang} ${theme}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('wled-theme', t), theme);
      await page.goto(`/?lang=${lang}`);
      await expect(page.getByRole('heading', { level: 1, name: 'WLED Software Installation' })).toBeVisible();
      expect(await seriousA11y(page)).toEqual([]);
      await expect(page).toHaveScreenshot(`start-${lang}-${theme}.png`, { fullPage: true, animations: 'disabled' });
    });
  }
}

test('ABC! board shows the recommended firmware', async ({ page }) => {
  await page.goto('/?lang=de');
  await page.getByRole('button', { name: /ABC! WLED Controller V57/ }).click();
  const panel = page.getByRole('region', { name: 'Über USB installieren' }).first();
  await expect(panel.getByText('Empfohlen')).toBeVisible();
  await expect(panel.getByRole('heading', { name: /16\.0\.1/ })).toBeVisible();
  // the MultiRelay build is its own variant, recognisable by its feature tag
  const multiRelay = page.getByRole('radio', { name: /16\.0\.1.*MultiRelay/ });
  await expect(multiRelay).toHaveCount(1);
  await multiRelay.check();
  await expect(panel.getByText('MultiRelay', { exact: true })).toBeVisible();
  await page
    .getByRole('radio', { name: /16\.0\.1/ })
    .first()
    .check();
  expect(await seriousA11y(page)).toEqual([]);
  await expect(page).toHaveScreenshot('board-v57.png', { fullPage: true, animations: 'disabled' });
});

test('chip path to a variant and ESP Web Tools is ready', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.getByRole('button', { name: /^ESP32-S3/ }).click();
  await page.getByRole('button', { name: /WLED \(official\)/ }).click();
  await page.getByRole('button', { name: /^0\.15\.3/ }).click();
  await page.getByRole('radio').nth(2).check();
  await expect(page.locator('esp-web-install-button')).toBeAttached();
  const manifestUrl = await page.locator('esp-web-install-button').getAttribute('manifest');
  expect(manifestUrl).toMatch(/^blob:/);
  // the generated manifest points to files that are really served
  const manifest = await page.evaluate(async (u) => (await fetch(u!)).json(), manifestUrl);
  expect(manifest.builds[0].chipFamily).toBe('ESP32-S3');
  for (const part of manifest.builds[0].parts) {
    const r = await page.request.get(part.path);
    expect(r.ok(), part.path).toBe(true);
    expect(r.headers()['content-type'], part.path).not.toMatch(/html/);
  }
  expect(await seriousA11y(page)).toEqual([]);
});

test('all versions tab and expert list', async ({ page }) => {
  await page.goto('/?lang=de#versions');
  await expect(page.getByText('Welche Version gibt es für welchen Chip?')).toBeVisible();
  expect(await seriousA11y(page)).toEqual([]);
  await expect(page).toHaveScreenshot('versions.png', { fullPage: true, animations: 'disabled' });
  await page.getByRole('tab', { name: /Expertenliste/ }).click();
  await page.getByRole('searchbox').fill('s3 16 mb');
  await expect(page.getByText(`von ${FIRMWARE_COUNT}`)).toBeVisible();
  expect(await seriousA11y(page)).toEqual([]);
});

test('oldmethod.html redirects to the start page (INS-14)', async ({ page }) => {
  // forwards at once, so it counts the visit itself (G-23)
  expect(await (await page.request.get('/oldmethod.html')).text()).toContain(COUNTER_BOOT_SCRIPT);
  await page.goto('/oldmethod.html');
  await expect(page).toHaveURL(/\/$|\/index\.html$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('license PDF stays at its URL: wled-compile.github.io links to it (hard rule 1)', async ({ page }) => {
  const r = await page.request.get('/WLED_Software_Lizenzen.pdf');
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toContain('pdf');
});

test('without Web Serial the install button is disabled, download stays (INS-17)', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'serial', { get: () => undefined }));
  await page.goto('/?lang=de&board=v43');
  await expect(page.getByText('Installation über USB ist in diesem Browser nicht möglich.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Über USB installieren' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Dateien herunterladen/ })).toBeEnabled();
});

test('help list opens with chip-specific tips first (INS-15)', async ({ page }) => {
  await page.goto('/?lang=de&chip=ESP32-S3');
  await page.getByRole('button', { name: 'Hilfe' }).click();
  const dlg = page.getByRole('dialog', { name: 'Hilfe bei Problemen' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('wichtig für ESP32-S3')).toBeVisible();
  expect(await seriousA11y(page)).toEqual([]);
});

test('no horizontal scrolling (G-06)', async ({ page }) => {
  for (const url of ['/?lang=de', '/?lang=de&board=v43', '/?lang=de#versions', '/?lang=de#expert']) {
    await page.goto(url);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, url).toBeLessThanOrEqual(0);
  }
});

test('no request to external hosts (G-24)', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!['localhost', ''].includes(new URL(r.url()).hostname) && !r.url().startsWith('blob:')) external.push(r.url());
  });
  await page.goto('/?lang=de&board=v43');
  await page.waitForLoadState('networkidle');
  expect(external).toEqual([]);
});
