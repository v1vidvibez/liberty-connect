import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import path from 'node:path';

export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: ['@liberty-connect/protocol', '@liberty-connect/map-core'],
      }),
    ],
    resolve: {
      alias: {
        '@liberty-connect/protocol': path.resolve(__dirname, '../../packages/protocol/src/index.ts'),
        '@liberty-connect/map-core': path.resolve(__dirname, '../../packages/map-core/src/index.ts'),
      },
    },
  },
  preload: {
    plugins: [
      externalizeDepsPlugin({
        exclude: ['@liberty-connect/protocol', '@liberty-connect/map-core'],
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
    resolve: {
      alias: {
        '@liberty-connect/protocol': path.resolve(__dirname, '../../packages/protocol/src/index.ts'),
        '@liberty-connect/map-core': path.resolve(__dirname, '../../packages/map-core/src/index.ts'),
      },
    },
  },
});
