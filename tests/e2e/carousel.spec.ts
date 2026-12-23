import { expect, test } from '@playwright/test';

test('carousel: every slide has the same size, the section keeps its height, only one slide is reachable (G-05)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?lang=en');
  const carousel = page.locator('.wled-carousel');
  await carousel.scrollIntoViewIfNeeded();
  const layout = () =>
    page.evaluate(() => {
      const r = document.querySelector('.wled-carousel-slide.active img')!.getBoundingClientRect();
      return { width: r.width, height: r.height, section: document.querySelector('.wled-carousel')!.getBoundingClientRect().height };
    });
  const first = await layout();
  expect(first.height).toBeGreaterThan(50);
  const fits = await page.locator('.wled-carousel-slide img').evaluateAll((l) => l.map((i) => getComputedStyle(i).objectFit));
  expect(new Set(fits)).toEqual(new Set(['contain'])); // scaled, never distorted
  const count = await page.locator('.wled-carousel-slide').count();
  for (let i = 1; i < count; i++) {
    await carousel.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('.wled-carousel-slide').nth(i)).toBeVisible();
    await expect(carousel.getByRole('link')).toHaveCount(1);
    expect(await layout()).toEqual(first);
  }
});

test('carousel advances by itself with a cross-fade and stops on pause (G-05)', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?lang=en');
  const carousel = page.locator('.wled-carousel');
  const slides = page.locator('.wled-carousel-slide');
  const active = () => slides.evaluateAll((l) => l.findIndex((e) => e.classList.contains('active')));
  await carousel.scrollIntoViewIfNeeded();
  await expect.poll(() => slides.locator('img').evaluateAll((l) => l.every((i) => (i as HTMLImageElement).complete))).toBe(true);
  expect(await slides.first().evaluate((e) => getComputedStyle(e).transitionProperty)).toContain('opacity');
  // the clock keeps running in real time, so compare relative to the current slide
  const before = await active();
  await page.clock.runFor(5100);
  await expect.poll(active).not.toBe(before);
  await carousel.getByRole('button', { name: 'Pause' }).click();
  await page.mouse.move(0, 0);
  const paused = await active();
  await page.clock.runFor(20000);
  // 20 s = 4 changes of 5 slides: never back at the same one by chance
  expect(await active()).toBe(paused);
});
