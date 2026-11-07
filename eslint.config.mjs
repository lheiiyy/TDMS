import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig([
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/generated/**',
      'archive/**',
      'graphify-out/**',
    ],
  },
  tseslint.configs.recommended,
  {
    // packages/shared holds pure rules: no I/O, no clock, no framework or driver (CLAUDE.md, PLAN section 1).
    files: ['packages/shared/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '^(node:)?(fs|net|http|https|dns|tls|child_process|worker_threads|crypto)(/.*)?$',
              message: 'Rules do no I/O. Use an adapter in the app, not packages/shared.',
            },
            {
              group: ['pg', '@prisma/*', '@nestjs/*', 'react', 'react-dom'],
              message: 'packages/shared must not depend on a driver or a framework.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'process', message: 'Rules read no environment.' },
        { name: 'fetch', message: 'Rules do no I/O.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'Rules do not read the clock; take the date as an argument.',
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Rules do not read the clock; take the date as an argument.',
        },
        {
          selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
          message: 'Rules are deterministic; ids and randomness come from an adapter.',
        },
      ],
    },
  },
]);
