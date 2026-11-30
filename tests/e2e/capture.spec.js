import { expect, test } from '@playwright/test';
import { START, drive, lampMarkers, offset, openApp, pendingMarkers, startGps } from './helpers.js';

test('simulated drive with changing direction updates heading, status and marker', async ({ page }) => {
  await openApp(page);
  await startGps(page);
  await expect(page.getByTestId('gps-status')).toContainText('GPS');
  const p = await drive(page, { bearing: 0 });
  await expect(page.getByTestId('heading')).toHaveText('0° GPS');
  await expect(page.getByTestId('gps-status')).toHaveAttribute('data-state', 'ok');
  await expect(page.locator('.pos-marker.has-heading')).toHaveCount(1);
  // legs are spaced in time so the implied speed stays plausible (jump filter)
  await page.waitForTimeout(2200);
  await drive(page, { from: offset(p, 90, 10), bearing: 90, steps: 2 });
  await expect(page.getByTestId('heading')).toHaveText('90° GPS');
  const rot = await page.locator('.pos-arrow').evaluate((el) => el.style.transform);
  expect(rot).toBe('rotate(90deg)');
  // derived heading when no native heading is delivered
  await page.waitForTimeout(3200);
  await drive(page, { from: offset(p, 90, 30), bearing: 180, steps: 3, native: false });
  await expect(page.getByTestId('heading')).toHaveText(/^180° abgeleitet$/);
});

test('capture, reload persistence, undo and marker editing', async ({ page }) => {
  await openApp(page);
  await startGps(page);
  await drive(page);
  await page.getByTestId('capture-right-standard').click();
  await expect(page.getByTestId('light-count')).toHaveText('1 Laterne');
  await expect(lampMarkers(page)).toHaveCount(1);
  await expect(page.getByTestId('toast')).toContainText('Neue Laterne');

  await page.reload();
  await expect(page.getByTestId('light-count')).toHaveText('1 Laterne');
  await expect(lampMarkers(page)).toHaveCount(1);

  // edit: type + note
  await lampMarkers(page).first().click();
  await expect(page.locator('#editor-sheet')).toBeVisible();
  await page.getByTestId('edit-type').selectOption('christmas_star');
  await page.getByTestId('edit-note').fill('Mast 7 <b>fett</b>');
  await page.getByTestId('edit-save-note').click();
  await page.locator('.sheet-close').click();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('streetlight-mapper.state.v1')));
  expect(stored.lights[0].typeId).toBe('christmas_star');
  expect(stored.lights[0].note).toBe('Mast 7 <b>fett</b>');
  // user text is rendered as text, never as HTML
  await lampMarkers(page).first().click();
  await expect(page.getByTestId('edit-note')).toHaveValue('Mast 7 <b>fett</b>');
  await expect(page.locator('#editor-sheet b')).toHaveCount(0);
  await page.locator('.sheet-close').click();

  // undo the note and the type change (new revisions)
  const rev = stored.revision;
  await page.getByTestId('undo').click();
  await page.getByTestId('undo').click();
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('streetlight-mapper.state.v1')));
  expect(after.lights[0].typeId).toBe('standard');
  expect(after.revision).toBe(rev + 2);

  // move via drag in explicit edit mode
  await lampMarkers(page).first().click();
  await page.getByTestId('edit-move').click();
  const box = await lampMarkers(page).first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 10, { steps: 5 });
  await page.mouse.up();
  await page.getByTestId('move-save').click();
  const moved = await page.evaluate(() => JSON.parse(localStorage.getItem('streetlight-mapper.state.v1')));
  expect(moved.lights[0].manuallyAdjusted).toBe(true);
  expect(moved.lights[0].position.longitude).toBeGreaterThan(after.lights[0].position.longitude);

  // delete with confirmation
  await lampMarkers(page).first().click();
  await page.getByTestId('edit-delete').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('light-count')).toHaveText('0 Laternen');
});

test('duplicate warning creates an open capture; capturing continues; review resolves it', async ({ page }) => {
  await openApp(page);
  await startGps(page);
  const p = await drive(page);
  await page.getByTestId('capture-right-standard').click();
  await expect(page.getByTestId('light-count')).toHaveText('1 Laterne');

  // second capture 5 m further: inside the 8 m review radius, outside 3 m
  await page.waitForTimeout(600);
  await drive(page, { from: offset(p, 0, 5), steps: 1 });
  await page.getByTestId('capture-right-standard').click();
  await expect(page.getByTestId('toast')).toContainText('Zur Prüfung');
  await expect(page.getByTestId('pending-count')).toHaveText('1 offen');
  await expect(pendingMarkers(page)).toHaveCount(1);
  await expect(page.getByTestId('light-count')).toHaveText('1 Laterne');

  // further capture is possible while the review is open
  await page.waitForTimeout(600);
  await drive(page, { from: offset(p, 0, 80), steps: 2 });
  await page.getByTestId('capture-left-standard').click();
  await expect(page.getByTestId('light-count')).toHaveText('2 Laternen');

  // open capture survives reload
  await page.reload();
  await expect(page.getByTestId('pending-count')).toHaveText('1 offen');

  await page.getByTestId('review-btn').click();
  await expect(page.getByTestId('pending-card')).toHaveCount(1);
  await page.getByTestId('assign').first().click();
  await expect(page.getByTestId('pending-count')).toBeHidden();
  await expect(pendingMarkers(page)).toHaveCount(0);
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('streetlight-mapper.state.v1')));
  expect(s.lights).toHaveLength(2);
  expect(s.lights.map((l) => l.measurements.length).sort()).toEqual([1, 2]);
});

test('opposite-direction pass is assigned to the same lamp (no duplicate)', async ({ page }) => {
  await openApp(page);
  await startGps(page);
  // northbound, lamp on the left at 7 m
  await drive(page, { from: START, steps: 2 });
  const p = await page.evaluate(() => window.__slm.app.fix);
  await page.getByTestId('capture-left-standard').click();
  await expect(page.getByTestId('light-count')).toHaveText('1 Laterne');
  // southbound in the opposite lane (4 m west), same lamp on the right at 3 m
  await page.waitForTimeout(600);
  const lane = offset({ latitude: p.latitude, longitude: p.longitude }, 270, 4);
  await drive(page, { from: offset(lane, 0, 20), bearing: 180, steps: 3, meters: 10 });
  await page.evaluate(() => window.__slm.app.fix);
  // last pushed fix is 0 m from `lane` → lamp at lane + 3 m west = original lamp
  await page.getByTestId('capture-right-standard').click();
  await expect(page.getByTestId('toast')).toContainText('zugeordnet');
  await expect(page.getByTestId('light-count')).toHaveText('1 Laterne');
});

test('stale GPS blocks capturing with a reason', async ({ page }) => {
  await openApp(page);
  await startGps(page);
  await drive(page);
  await expect(page.getByTestId('capture-left-standard')).toBeEnabled();
  await expect(page.getByTestId('capture-left-standard')).toBeDisabled({ timeout: 6000 });
  await expect(page.getByTestId('capture-reason')).toContainText('veraltet');
});

test('a failing storage commit changes neither counter nor confirmed markers', async ({ page }) => {
  await openApp(page);
  await startGps(page);
  await drive(page);
  await page.evaluate(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await page.getByTestId('capture-right-standard').click();
  await expect(page.getByTestId('toast')).toContainText('NICHT gespeichert');
  await expect(page.getByTestId('light-count')).toHaveText('0 Laternen');
  await expect(lampMarkers(page)).toHaveCount(0);
});
