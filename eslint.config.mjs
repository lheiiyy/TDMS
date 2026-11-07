import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig([
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      'archive/**',
      'graphify-out/**',
    ],
  },
  tseslint.configs.recommended,
]);
