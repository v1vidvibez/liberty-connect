import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

interface RuntimeInfo {
  appId: string;
  protocolVersion: number;
  userDataPath: string;
  sandbox: boolean;
  contextIsolation: boolean;
  nodeIntegration: boolean;
}

const PACKAGED_TARGETS = [
  { appId: 'host', exeName: 'LibertyConnect-Host.exe' },
  { appId: 'phone', exeName: 'LibertyConnect-Phone.exe' },
  { appId: 'tablet', exeName: 'LibertyConnect-Tablet.exe' },
] as const;

test('Packaged Host, Phone, and Tablet binaries boot cleanly and concurrently outside dev mode', async () => {
  const repoRoot = path.resolve(process.cwd());
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-packaged-boot-'));
  const launched: Array<{ appId: string; app: ElectronApplication; userDataDir: string }> = [];

  try {
    for (const target of PACKAGED_TARGETS) {
      const exePath = path.join(repoRoot, 'dist', 'build', target.appId, 'win-unpacked', target.exeName);
      expect(fs.existsSync(exePath)).toBe(true);

      const userDataDir = path.join(tempRoot, target.appId);
      fs.mkdirSync(userDataDir, { recursive: true });

      const childEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (k === 'ELECTRON_RUN_AS_NODE' || v === undefined) continue;
        childEnv[k] = v;
      }
      childEnv.LIBERTY_CONNECT_USER_DATA = userDataDir;
      childEnv.LIBERTY_CONNECT_HEADLESS = '1';

      const electronApp = await electron.launch({
        executablePath: exePath,
        env: childEnv,
      });
      launched.push({ appId: target.appId, app: electronApp, userDataDir });
    }

    const seenDirs = new Set<string>();

    for (const entry of launched) {
      const page = await entry.app.firstWindow();
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => {
        pageErrors.push(err.message);
      });

      await page.waitForFunction((expectedAppId) => {
        const el = document.getElementById('status');
        return el !== null && (el.textContent ?? '').includes(`Ready (${expectedAppId}, protocol v1)`);
      }, entry.appId);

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
          info,
        };
      });

      expect(check.hasRequire).toBe(false);
      expect(check.hasProcess).toBe(false);
      expect(check.info?.appId).toBe(entry.appId);
      expect(check.info?.sandbox).toBe(true);
      expect(check.info?.contextIsolation).toBe(true);
      expect(check.info?.nodeIntegration).toBe(false);
      expect(path.resolve(check.info!.userDataPath)).toBe(path.resolve(entry.userDataDir));
      seenDirs.add(path.resolve(check.info!.userDataPath));

      if (entry.appId === 'host') {
        await expect(page.getByText('Firebase Disconnected')).toBeVisible();
        await expect(page.getByText('ER:LC Live Feed: Standby (Host closed)')).toBeVisible();
      } else if (entry.appId === 'tablet') {
        await expect(page.getByTestId('tablet-access-denied')).toBeVisible();
      } else if (entry.appId === 'phone') {
        await expect(page.getByText('Welcome to Liberty Connect Phone')).toBeVisible();
      }

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    }

    expect(seenDirs.size).toBe(3);
  } finally {
    for (const entry of launched) {
      await entry.app.close();
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
