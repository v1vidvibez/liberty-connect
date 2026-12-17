import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronExecutablePath = require('electron') as string;

test('Host Setup Wizard & clean-boot Manager Dashboard start with zero fabricated state and zero updater UI', async () => {
  const repoRoot = path.resolve(process.cwd());
  const mainEntry = path.join(repoRoot, 'apps', 'host', 'out', 'main', 'index.js');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-host-e2e-'));

  const childEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k === 'ELECTRON_RUN_AS_NODE' || v === undefined) continue;
    childEnv[k] = v;
  }
  childEnv.LIBERTY_CONNECT_USER_DATA = userDataDir;
  childEnv.LIBERTY_CONNECT_HEADLESS = '1';

  const app = await electron.launch({
    executablePath: electronExecutablePath,
    args: [mainEntry],
    env: childEnv,
  });

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  try {
    const page = await app.firstWindow();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 920, height: 660 });
    await page.waitForFunction(() => {
      const el = document.getElementById('status');
      return el !== null && (el.textContent ?? '').startsWith('Ready (host');
    });

    await expect(page.getByText('Firebase Disconnected')).toBeVisible();
    await expect(page.getByText('ER:LC Live Feed: Standby (Host closed)')).toBeVisible();
    await expect(page.getByText('Host First-Run Setup Wizard')).toBeVisible();

    // Walk Setup Wizard into Standalone Companion Mode
    await page.getByRole('button', { name: 'Skip Step' }).click();
    await page.getByRole('button', { name: 'Skip to Standalone Companion Mode' }).click();
    await expect(page.getByText('Standalone / Firebase-Only Companion Mode enabled.')).toBeVisible();
    await page.getByRole('button', { name: 'Finish Setup & Open Manager' }).click();

    // Verify Manager clean state across widescreen viewport
    await page.setViewportSize({ width: 1366, height: 820 });
    await expect(page.getByText('Waiting for ER:LC Feed')).toBeVisible();
    await expect(page.getByText('0 / 0')).toBeVisible();

    await page.getByRole('button', { name: 'Map Calibration' }).click();
    await expect(page.getByText('Unverified', { exact: true })).toBeVisible();
    await expect(page.getByText('Anchors Collected: 0')).toBeVisible();

    // Explicitly assert zero Software Update UI
    await expect(page.getByText(/Software Update/i)).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
