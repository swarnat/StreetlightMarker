import { expect, test } from '@playwright/test';
import { drive, lampMarkers, openApp, startGps } from './helpers.js';

test('GPS permission denied is shown distinctly (real Geolocation adapter)', async ({ page, context }) => {
  await context.clearPermissions();
  await openApp(page, { simulate: false });
  await page.evaluate(() => {
    navigator.geolocation.watchPosition = (_ok, err) => {
      setTimeout(() => err({ code: 1, message: 'denied' }), 10);
      return 1;
    };
  });
  await startGps(page);
  await expect(page.getByTestId('gps-error-permission')).toBeVisible();
  await expect(page.getByTestId('gps-status')).toHaveAttribute('aria-pressed', 'false');
});

test('real Geolocation adapter delivers positions', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 50.7448, longitude: 12.6752, accuracy: 6 });
  await openApp(page, { simulate: false });
  await startGps(page);
  await expect(page.getByTestId('gps-status')).toContainText('±6 m');
  // no heading from a static position → capture disabled with reason
  await expect(page.getByTestId('capture-reason')).toContainText('Fahrtrichtung');
});

test('missing map tiles: neutral map with notice, capturing still works', async ({ page }) => {
  await openApp(page);
  await startGps(page);
  await drive(page);
  await expect(page.getByTestId('map-notice')).toBeVisible();
  await page.getByTestId('capture-left-standard').click();
  await expect(lampMarkers(page)).toHaveCount(1);
});

test.describe('service worker', () => {
  test.use({ serviceWorkers: 'allow' });
  test('app shell starts offline after the first visit', async ({ page, context }) => {
    await openApp(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload(); // now controlled by the service worker
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('light-count')).toBeVisible();
    await expect(page.getByTestId('gps-start')).toBeVisible();
    await context.setOffline(false);
  });
});
