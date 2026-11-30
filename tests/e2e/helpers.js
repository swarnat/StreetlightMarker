import { expect } from '@playwright/test';

export const START = { latitude: 50.7448, longitude: 12.6752 };

/** Opens the app with the injectable GPS simulation and blocked map tiles. */
export async function openApp(page, { simulate = true, tiles = false, noShare = true } = {}) {
  if (!tiles) await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.addInitScript(
    ({ simulate, noShare }) => {
      if (simulate) window.__SLM_SIMULATE_GPS__ = true;
      if (noShare) {
        // deterministic: force the download path instead of the OS share sheet
        Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
      }
    },
    { simulate, noShare },
  );
  await page.goto('./');
  await expect(page.getByTestId('light-count')).toBeVisible();
}

export async function startGps(page) {
  await page.getByTestId('gps-start').click();
}

/**
 * Pushes simulated fixes: moves `meters` per step along `bearing`, last fix "now".
 * Returns the final position.
 */
export async function drive(page, { from = START, bearing = 0, steps = 3, meters = 10, accuracy = 4, speed = 10, native = true } = {}) {
  return page.evaluate(
    ({ from, bearing, steps, meters, accuracy, speed, native }) => {
      const R = 6371000;
      const rad = (d) => (d * Math.PI) / 180;
      const dest = (p, b, d) => {
        const δ = d / R;
        const θ = rad(b);
        const φ1 = rad(p.latitude);
        const λ1 = rad(p.longitude);
        const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
        const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
        return { latitude: (φ2 * 180) / Math.PI, longitude: (λ2 * 180) / Math.PI };
      };
      const { gps } = window.__slm;
      const now = Date.now();
      let p = from;
      for (let i = 0; i < steps; i += 1) {
        const t = now - (steps - 1 - i) * Math.round((meters / speed) * 1000);
        gps.push({ ...p, accuracy, heading: native ? bearing : null, speed: native ? speed : null, timestamp: t });
        if (i < steps - 1) p = dest(p, bearing, meters);
      }
      return p;
    },
    { from, bearing, steps, meters, accuracy, speed, native },
  );
}

/** Position `m` metres from `p` along `bearing` (node side). */
export function offset(p, bearing, m) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const δ = m / R;
  const θ = rad(bearing);
  const φ1 = rad(p.latitude);
  const λ1 = rad(p.longitude);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { latitude: (φ2 * 180) / Math.PI, longitude: (λ2 * 180) / Math.PI };
}

export const lampMarkers = (page) => page.locator('.lamp-marker');
export const pendingMarkers = (page) => page.locator('.pending-marker');
