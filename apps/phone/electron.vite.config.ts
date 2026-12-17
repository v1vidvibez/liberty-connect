import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { stylexVite } from './vite-stylex';

const duoRoot = path.resolve(__dirname, 'src/renderer/duo');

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
    publicDir: path.resolve(__dirname, 'src/renderer/public'),
    plugins: [stylexVite(), react()],
    resolve: {
      alias: {
        '@liberty-connect/protocol': path.resolve(__dirname, '../../packages/protocol/src/index.ts'),
        '@liberty-connect/map-core': path.resolve(__dirname, '../../packages/map-core/src/index.ts'),
        '@liberty-connect/ui-kit': path.resolve(__dirname, '../../packages/ui-kit/src/index.ts'),
        '@duo/uikit': path.join(duoRoot, 'uikit'),
        '@duo/sdk': path.join(duoRoot, 'sdk'),
        '@duo/fixtures': path.join(duoRoot, 'fixtures'),
        '@duo/apps': path.join(duoRoot, 'apps'),
        '@duo/boot': path.join(duoRoot, 'shell/main.ts'),
      },
    },
  },
});
