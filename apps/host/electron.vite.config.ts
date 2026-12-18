import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const devRelaxCspPlugin = {
  name: 'lc-dev-relax-csp',
  apply: 'serve' as const,
  transformIndexHtml(html: string) {
    return html.replace(
      /content="[^"]*script-src 'self'[^"]*"/,
      `content="default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' lcapp:; connect-src 'self' data: blob: ws://localhost:* http://localhost:*; object-src 'none'; base-uri 'none'"`,
    );
  },
};

export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: ['@liberty-connect/protocol', '@liberty-connect/map-core', 'firebase'],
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
    server: { port: 5173 },
    plugins: [devRelaxCspPlugin, react()],
    resolve: {
      alias: {
        '@liberty-connect/protocol': path.resolve(__dirname, '../../packages/protocol/src/index.ts'),
        '@liberty-connect/map-core': path.resolve(__dirname, '../../packages/map-core/src/index.ts'),
      },
    },
  },
});
