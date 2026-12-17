import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/out/**',
      '**/release/**',
      '**/node_modules/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['scripts/**/*.mjs', 'tests/packaging/**/*.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['packages/**/*.ts', 'packages/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'electron',
                'electron/*',
                'firebase',
                'firebase/*',
                'apps/*',
                '**/apps/**',
                '@liberty-connect/host',
                '@liberty-connect/phone',
                '@liberty-connect/tablet',
              ],
              message: 'Shared packages must remain pure and free of Electron, Firebase SDK, or app code.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/phone/**/*.ts', 'apps/phone/**/*.tsx', 'apps/tablet/**/*.ts', 'apps/tablet/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@liberty-connect/host',
                '@liberty-connect/host/*',
                '**/apps/host/**',
                '../host/**',
                '../../host/**',
                'ws',
                '**/erlc/**',
              ],
              message: 'Client apps (phone/tablet) must never import Host, WebSocketServer, or ER:LC API client code.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/*/src/renderer/**/*.ts', 'apps/*/src/renderer/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'electron',
                'electron/*',
                'node:*',
                'fs',
                'fs/*',
                'path',
                'crypto',
                'child_process',
                'os',
                'net',
                'dns',
                'http',
                'https',
                'ws',
                '@liberty-connect/host',
                '**/erlc/**',
              ],
              message: 'Renderers must remain strictly sandboxed with zero Electron/Node/Host imports.',
            },
          ],
        },
      ],
    },
  },
);
