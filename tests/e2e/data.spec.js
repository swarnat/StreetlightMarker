import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { drive, lampMarkers, offset, openApp, startGps } from './helpers.js';

test('export full backup, clear inventory and restore via import', async ({ page }, testInfo) => {
  await openApp(page);
  await startGps(page);
  const p = await drive(page);
  await page.getByTestId('capture-right-standard').click();
  await page.waitForTimeout(600);
  await drive(page, { from: offset(p, 0, 60), steps: 2 });
  await page.getByTestId('capture-left-standard').click();
  await expect(page.getByTestId('light-count')).toHaveText('2 Laternen');

  await page.getByTestId('export-btn').click();
  await expect(page.getByTestId('export-status')).toContainText('Ungesicherte');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-full').click()]);
  expect(download.suggestedFilename()).toMatch(/^streetlights_\d{4}-\d{2}-\d{2}_\d{6}\.geojson$/);
  const file = testInfo.outputPath('backup.geojson');
  await download.saveAs(file);
  const fc = JSON.parse(readFileSync(file, 'utf8'));
  expect(fc.type).toBe('FeatureCollection');
  expect(fc.features).toHaveLength(2);
  expect(fc.features[0].geometry.coordinates[0]).toBeCloseTo(12.675, 2); // [lon, lat]
  expect(fc.streetlight_mapper.schemaVersion).toBe(1);
  await expect(page.getByTestId('toast')).toContainText('prüfen');

  // clear all (explicit confirmation)
  await page.getByTestId('settings-btn').click();
  await page.getByTestId('clear-all').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('light-count')).toHaveText('0 Laternen');

  // import with preview + confirmation
  await page.getByTestId('settings-btn').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-open').click()]);
  await chooser.setFiles(file);
  await expect(page.getByTestId('import-summary')).toContainText('2 Laternen');
  await page.getByTestId('import-confirm').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('light-count')).toHaveText('2 Laternen');
  await expect(lampMarkers(page)).toHaveCount(2);
  const restored = await page.evaluate(() => JSON.parse(localStorage.getItem('streetlight-mapper.state.v1')));
  expect(restored.lights.map((l) => l.id).sort()).toEqual(fc.features.map((f) => f.id).sort());
});

test('invalid import files are rejected', async ({ page }, testInfo) => {
  await openApp(page);
  const bad = testInfo.outputPath('bad.geojson');
  writeFileSync(bad, '{"type":"Feature"}');
  await page.getByTestId('settings-btn').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import-open').click()]);
  await chooser.setFiles(bad);
  await expect(page.getByTestId('import-errors')).toContainText('FeatureCollection');
});

test('corrupt stored JSON is not overwritten and can be exported raw', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('streetlight-mapper.state.v1', '{"lights": [ broken');
      sessionStorage.setItem('seeded', '1');
    }
  });
  await openApp(page);
  await expect(page.locator('#storage-problem')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('raw-export').click()]);
  expect(download.suggestedFilename()).toMatch(/rohdaten/);
  expect(await page.evaluate(() => localStorage.getItem('streetlight-mapper.state.v1'))).toBe('{"lights": [ broken');
});
