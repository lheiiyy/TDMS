import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// E2E_ECHO_URL is set only by playwright.config.ts: it sends the sign-in call to the local echo
// server in e2e/echo-server.mjs. Unset in every normal run, so dev, build and production are unchanged.
const echo = process.env.E2E_ECHO_URL;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: echo ? { proxy: { '/api/v1/auth/sign-in': { target: echo, changeOrigin: false } } } : {},
  test: {
    environment: 'node',
    // index.css is read as text by src/theme.test.ts (contrast check of the theme tokens).
    css: { include: [/index\.css/] },
    // e2e/ holds the Playwright checks (`npm run e2e`), not Vitest tests.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
