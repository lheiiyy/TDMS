import { defineConfig, devices } from '@playwright/test';

// FS-15 shell checks: layout, overflow, focus and target size at 360, 768 and 1280 px, plus the
// screenshots in docs/screens/fs-15/. Run with `npm run e2e -w apps/web` (not part of `npm test`).
const PORT = 4173;
// FS-16 auth checks run against the Vite dev server (development allows an http://127.0.0.1 API
// base URL, so the mocked /api/v1/auth/* calls are same-origin).
const DEV_PORT = 4174;
// FS-15-E2E: local echo server; the dev server proxies /api/v1/auth/sign-in to it (e2e only).
const ECHO_PORT = 4175;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  outputDir: './test-results',
  fullyParallel: true,
  // In CI the HTML report is written to playwright-report/ and uploaded as an artifact on failure.
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    {
      command: `npx vite build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
      url: `http://127.0.0.1:${PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_API_BASE_URL: 'https://tdms-test.invalid' },
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${DEV_PORT} --strictPort`,
      url: `http://127.0.0.1:${DEV_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        VITE_API_BASE_URL: `http://127.0.0.1:${DEV_PORT}`,
        E2E_ECHO_URL: `http://127.0.0.1:${ECHO_PORT}`,
      },
    },
    {
      command: 'node e2e/echo-server.mjs',
      url: `http://127.0.0.1:${ECHO_PORT}`,
      reuseExistingServer: false,
      env: { ECHO_PORT: String(ECHO_PORT) },
    },
  ],
});
