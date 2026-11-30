import { defineConfig, devices } from '@playwright/test';

/**
 * Browser integration tests against the production build (vite preview).
 * Default: Chromium with iPhone viewports/touch emulation.
 * WebKit (closest to iOS Safari) is enabled with PW_WEBKIT=1 once its system
 * dependencies are installed (`npx playwright install --with-deps webkit`).
 * Neither replaces the manual test on a real iPhone (see README).
 */
const iphone = (name) => ({ ...devices[name], browserName: 'chromium', defaultBrowserType: 'chromium' });

const projects = [
  { name: 'iphone-13', use: iphone('iPhone 13') },
  { name: 'iphone-se', use: iphone('iPhone SE') },
];
if (process.env.PW_WEBKIT) projects.push({ name: 'webkit-iphone-13', use: { ...devices['iPhone 13'] } });

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173/',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects,
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
});
