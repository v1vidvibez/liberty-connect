import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronExecutablePath = require('electron') as string;

interface RuntimeInfo {
  appId: string;
  protocolVersion: number;
  userDataPath: string;
  sandbox: boolean;
  contextIsolation: boolean;
  nodeIntegration: boolean;
}

const APPS = ['host', 'phone', 'tablet'] as const;

test('launches Host, Phone, and Tablet Electron shells concurrently with isolation', async () => {
  const repoRoot = path.resolve(process.cwd());
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-smoke-'));
  const launched: Array<{ appId: (typeof APPS)[number]; app: ElectronApplication; userDataDir: string }> = [];

  try {
    for (const appId of APPS) {
      const mainEntry = path.join(repoRoot, 'apps', appId, 'out', 'main', 'index.js');
      expect(fs.existsSync(mainEntry)).toBe(true);

      const userDataDir = path.join(tempRoot, appId);
      fs.mkdirSync(userDataDir, { recursive: true });

      const childEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (k === 'ELECTRON_RUN_AS_NODE' || v === undefined) continue;
        childEnv[k] = v;
      }
      childEnv.LIBERTY_CONNECT_USER_DATA = userDataDir;
      childEnv.LIBERTY_CONNECT_HEADLESS = '1';

      const electronApp = await electron.launch({
        executablePath: electronExecutablePath,
        args: [mainEntry],
        env: childEnv,
      });

      launched.push({ appId, app: electronApp, userDataDir });
    }

    const seenUserDataPaths = new Set<string>();

    for (const entry of launched) {
      const page = await entry.app.firstWindow();
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrors.push(msg.text());
        }
      });
      page.on('pageerror', (err) => {
        pageErrors.push(err.message);
      });

      await page.waitForFunction(() => {
        const el = document.getElementById('status');
        return el !== null && (el.textContent ?? '').startsWith('Ready (');
      });

      const check = await page.evaluate(async () => {
        const w = window as unknown as {
          require?: unknown;
          process?: unknown;
          libertyConnect?: {
            appId: string;
            getRuntimeInfo: () => Promise<RuntimeInfo>;
          };
        };
        const info = w.libertyConnect ? await w.libertyConnect.getRuntimeInfo() : null;
        return {
          hasRequire: typeof w.require !== 'undefined',
          hasProcess: typeof w.process !== 'undefined',
          bridgeAppId: w.libertyConnect?.appId ?? null,
          statusText: document.getElementById('status')?.textContent ?? '',
          info,
        };
      });

      expect(check.hasRequire).toBe(false);
      expect(check.hasProcess).toBe(false);
      expect(check.bridgeAppId).toBe(entry.appId);
      expect(check.statusText).toContain(`Ready (${entry.appId}, protocol v1)`);
      expect(check.info).not.toBeNull();
      expect(check.info?.appId).toBe(entry.appId);
      expect(check.info?.sandbox).toBe(true);
      expect(check.info?.contextIsolation).toBe(true);
      expect(check.info?.nodeIntegration).toBe(false);
      expect(path.resolve(check.info!.userDataPath)).toBe(path.resolve(entry.userDataDir));

      seenUserDataPaths.add(path.resolve(check.info!.userDataPath));
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    }

    expect(seenUserDataPaths.size).toBe(3);
  } finally {
    for (const entry of launched) {
      await entry.app.close();
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
