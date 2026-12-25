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
  await expect(panel.getByText('Empfohlen', { exact: true })).toBeVisible();
  await expect(panel.getByRole('heading', { name: /16\.1\.0/ })).toBeVisible();
  // the MultiRelay build is its own variant, recognisable by its feature tag
  const multiRelay = page.getByRole('radio', { name: /16\.1\.0.*MultiRelay/ });
  await expect(multiRelay).toHaveCount(1);
  await multiRelay.check();
  await expect(panel.getByText('MultiRelay', { exact: true })).toBeVisible();
  await page
    .getByRole('radio', { name: /16\.1\.0/ })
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

for (const lang of ['de', 'en'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`required risk confirmation stands out and explains the locked buttons ${lang} ${theme} (INS-12)`, async ({ page }, info) => {
      await page.addInitScript((t) => localStorage.setItem('wled-theme', t), theme);
      await page.goto(`/?lang=${lang}&chip=ESP32-P4`);
      await page.getByRole('button', { name: /Troy/ }).click();
      await page.getByRole('button', { name: /^14\.5\.1\s/ }).click();
      const box = page.getByTestId('risk-box');
      const risk = box.getByRole('checkbox', { name: lang === 'de' ? /Ich habe verstanden/ : /I understand/ });
      const download = page.getByRole('button', { name: lang === 'de' ? /Dateien herunterladen/ : /Download files/ });
      const install = page.getByRole('button', { name: lang === 'de' ? 'Über USB installieren' : 'Install via USB' });
      await expect(risk).toHaveAccessibleDescription(lang === 'de' ? /^Pflicht:/ : /^Required:/);
      await expect(box.locator('label')).toHaveCSS('font-weight', '700');
      await expect(download).toBeDisabled();
      await expect(install).toBeDisabled();
      expect(await seriousA11y(page)).toEqual([]);
      await info.attach('locked', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      await risk.check();
      await expect(download).toBeEnabled();
      await expect(install).toBeEnabled();
      expect(await seriousA11y(page)).toEqual([]);
      await info.attach('confirmed', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    });
  }
}

// whole pages in dark mode (TODO 103); the variant step is covered by the INS-12 test above
const DARK_VIEWS: Record<string, (page: Page) => Promise<void>> = {
  'chip and firmware line': async (page) => {
    await page.goto('/?lang=de&chip=ESP32');
    await expect(page.getByRole('button', { name: /WLED \(offiziell\)/ })).toBeVisible();
  },
  'version step': async (page) => {
    await page.goto('/?lang=de&chip=ESP32');
    await page.getByRole('button', { name: /WLED \(offiziell\)/ }).click();
    await expect(page.getByRole('button', { name: /^17\.0\.0/ })).toBeVisible();
  },
  'browser without Web Serial': async (page) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'serial', { get: () => undefined }));
    await page.goto('/?lang=de&board=v43');
    await expect(page.getByText('Installation über USB ist in diesem Browser nicht möglich.')).toBeVisible();
  },
  'ABC! board': async (page) => {
    await page.goto('/?lang=de&board=v57');
    await expect(page.locator('#erase')).toBeVisible();
  },
  'all versions': async (page) => {
    await page.goto('/?lang=de#versions');
    await expect(page.getByText('Welche Version gibt es für welchen Chip?')).toBeVisible();
  },
  'versions of one chip': async (page) => {
    await page.goto('/?lang=de#versions');
    await page.getByRole('button', { name: 'ESP32-S3', exact: true }).click();
    await page.getByRole('button', { name: /^17\.0\.0/ }).click();
    await expect(page.locator('#erase')).toBeVisible();
  },
  'expert list': async (page) => {
    await page.goto('/?lang=de#expert');
    await page.getByRole('searchbox').fill('s3 16 mb');
    await page.getByRole('button', { name: 'Auswählen', exact: true }).first().click();
  },
  'failed detection': async (page) => {
    await page.addInitScript(() =>
      Object.defineProperty(Navigator.prototype, 'serial', {
        get: () => ({ requestPort: () => Promise.reject(new Error('test error')), addEventListener: () => {} }),
      }),
    );
    await page.goto('/?lang=de');
    await page.locator('.wled-detect').getByRole('button').click();
    await expect(page.getByText(/test error/)).toBeVisible();
  },
  help: async (page) => {
    await page.goto('/?lang=de&chip=ESP32-S3');
    await page.getByRole('button', { name: 'Hilfe' }).click();
    await expect(page.getByText('wichtig für ESP32-S3')).toBeVisible();
  },
};
for (const [name, open] of Object.entries(DARK_VIEWS)) {
  test(`dark mode is readable: ${name}`, async ({ page }, info) => {
    await page.addInitScript(() => localStorage.setItem('wled-theme', 'dark'));
    await open(page);
    await page.mouse.move(0, 0); // hover colours would hide a problem
    await info.attach('dark', {
      body: await page.screenshot({ fullPage: true, path: info.outputPath('dark.png') }),
      contentType: 'image/png',
    });
    expect(await seriousA11y(page)).toEqual([]);
  });
}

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

test('without Web Serial the risk confirmation unlocks only the download (INS-12, INS-17)', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'serial', { get: () => undefined }));
  await page.goto('/?lang=de&chip=ESP32-P4');
  await page.getByRole('button', { name: /Troy/ }).click();
  await page.getByRole('button', { name: /^14\.5\.1\s/ }).click();
  const download = page.getByRole('button', { name: /Dateien herunterladen/ });
  await expect(download).toBeDisabled();
  await page.getByRole('checkbox', { name: /Ich habe verstanden/ }).check();
  await expect(download).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Über USB installieren' })).toBeDisabled();
});

test('erase option explains both choices in English (INS-13)', async ({ page }) => {
  await page.goto('/?lang=en&board=v43');
  const erase = page.getByRole('checkbox', { name: 'Erase the whole flash first' });
  await expect(erase).toHaveAccessibleDescription(/will be lost/);
  await erase.uncheck();
  await expect(erase).toHaveAccessibleDescription(/usually kept/);
  expect(await seriousA11y(page)).toEqual([]);
});

// a silent fake port: ESP Web Tools finds no Improv and shows its plain dashboard; nothing is flashed
test('erase option decides what the real ESP Web Tools dialog does (INS-13)', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'on Android ESP Web Tools uses WebUSB instead of the faked serial port');
  await page.addInitScript(() => {
    const port = Object.assign(new EventTarget(), {
      readable: null as ReadableStream | null,
      writable: null as WritableStream | null,
      getInfo: () => ({}),
      setSignals: async () => {},
      getSignals: async () => ({}),
      async open() {
        this.readable = new ReadableStream();
        this.writable = new WritableStream();
      },
      async close() {
        this.readable = this.writable = null;
      },
    });
    Object.defineProperty(Navigator.prototype, 'serial', {
      get: () => Object.assign(new EventTarget(), { requestPort: async () => port, getPorts: async () => [] }),
    });
  });
  const dialog = page.locator('ewt-install-dialog');
  const open = async () => {
    await page.locator('esp-web-install-button').getByRole('button').click();
    await dialog.getByText(/^Install WLED/).click({ timeout: 20_000 });
  };
  await page.goto('/?lang=de&board=v43');
  const erase = page.getByRole('checkbox', { name: 'Flash vorher komplett löschen' });
  await expect(erase).toBeChecked();
  await expect(erase).toHaveAccessibleDescription(/gehen verloren/);
  await open();
  await expect(dialog.getByText('All data on the device will be erased.')).toBeVisible();

  await page.reload();
  await erase.uncheck();
  await expect(erase).toHaveAccessibleDescription(/bleiben in der Regel erhalten/);
  await open();
  // no second question: straight to the confirmation, without erasing
  await expect(dialog.getByText(/Do you want to install/)).toBeVisible();
  await expect(dialog.getByText(/erase the device/)).toHaveCount(0);
  expect(await dialog.evaluate((d) => (d as unknown as { _installErase: boolean })._installErase)).toBe(false);
  await expect(dialog.getByText('All data on the device will be erased.')).toHaveCount(0);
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
