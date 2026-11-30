import { expect, test } from '@playwright/test';
import { drive, openApp, startGps } from './helpers.js';

const viewports = [
  { name: 'iPhone SE', width: 375, height: 667 },
  { name: 'iPhone 13', width: 390, height: 844 },
  { name: 'iPhone Pro Max', width: 430, height: 932 },
  { name: 'small', width: 320, height: 568 },
];

async function assertNotCovered(page, locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  const vp = page.viewportSize();
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 0.5);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 0.5);
  const hit = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el?.closest('button')?.dataset.testid ?? null;
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  expect(hit).toBe(await locator.getAttribute('data-testid'));
}

for (const vp of viewports) {
  test(`layout ${vp.name}: no horizontal scroll, capture buttons visible and large`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openApp(page);
    await startGps(page);
    await drive(page);
    const buttons = await page.locator('.capture-btn').all();
    expect(buttons).toHaveLength(4);
    await expect(buttons[0]).toBeEnabled();
    for (const b of buttons) {
      await assertNotCovered(page, b);
      expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(80);
    }
    for (const id of ['undo', 'review-btn', 'stats-btn', 'export-btn', 'settings-btn', 'gps-status']) {
      expect((await page.getByTestId(id).boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    const scroll = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));
    expect(scroll.sw).toBeLessThanOrEqual(scroll.cw);
    expect(scroll.sh).toBeLessThanOrEqual(scroll.ch);
    // the map keeps a usable area
    expect((await page.locator('#map').boundingBox()).height).toBeGreaterThanOrEqual(120);
  });
}

test('typed layouts: 4 with two types (default), 2 untyped, type chips with more than two', async ({ page }) => {
  await openApp(page);
  await startGps(page);
  await drive(page);
  await expect(page.locator('.capture-btn')).toHaveCount(4);

  await page.getByTestId('settings-btn').click();
  await page.getByTestId('types-enabled').uncheck();
  await page.locator('.sheet-close').click();
  await expect(page.locator('.capture-btn')).toHaveCount(2);
  await expect(page.getByTestId('capture-left')).toBeVisible();

  await page.getByTestId('settings-btn').click();
  await page.getByTestId('types-enabled').check();
  await page.locator('.sheet-close').click();
  await expect(page.locator('.capture-btn')).toHaveCount(4);
  await expect(page.getByTestId('capture-left-christmas_star')).toBeVisible();
  for (const b of await page.locator('.capture-btn').all()) await assertNotCovered(page, b);

  await page.getByTestId('settings-btn').click();
  await page.getByTestId('new-type-name').fill('LED');
  await page.getByTestId('add-type').click();
  await page.locator('.sheet-close').click();
  await expect(page.locator('.capture-btn')).toHaveCount(2);
  await expect(page.locator('.type-chip')).toHaveCount(3);
  await expect(page.getByTestId('type-chip-standard')).toHaveAttribute('aria-checked', 'true');
});
