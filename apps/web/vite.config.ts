import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'node',
    // index.css is read as text by src/theme.test.ts (contrast check of the theme tokens).
    css: { include: [/index\.css/] },
    // e2e/ holds the Playwright checks (`npm run e2e`), not Vitest tests.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
