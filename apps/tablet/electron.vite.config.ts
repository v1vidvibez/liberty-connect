import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: ['@liberty-connect/protocol', '@liberty-connect/map-core', '@liberty-connect/ui-kit'],
      }),
    ],
    resolve: {
      alias: {
        '@liberty-connect/protocol': path.resolve(__dirname, '../../packages/protocol/src/index.ts'),
        '@liberty-connect/map-core': path.resolve(__dirname, '../../packages/map-core/src/index.ts'),
        '@liberty-connect/ui-kit': path.resolve(__dirname, '../../packages/ui-kit/src/index.ts'),
      },
    },
  },
  preload: {
    plugins: [
      externalizeDepsPlugin({
        exclude: ['@liberty-connect/protocol', '@liberty-connect/map-core', '@liberty-connect/ui-kit'],
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },
  renderer: {
    plugins: [react()],
    resolve: {
      alias: {
        '@liberty-connect/protocol': path.resolve(__dirname, '../../packages/protocol/src/index.ts'),
        '@liberty-connect/map-core': path.resolve(__dirname, '../../packages/map-core/src/index.ts'),
        '@liberty-connect/ui-kit': path.resolve(__dirname, '../../packages/ui-kit/src/index.ts'),
      },
    },
  },
});
