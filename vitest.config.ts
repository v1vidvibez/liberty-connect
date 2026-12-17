import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@liberty-connect/protocol': path.resolve(__dirname, 'packages/protocol/src/index.ts'),
      '@liberty-connect/map-core': path.resolve(__dirname, 'packages/map-core/src/index.ts'),
      '@liberty-connect/ui-kit': path.resolve(__dirname, 'packages/ui-kit/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    globals: false,
  },
});
