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
      return el !== null && el.getAttribute('data-app-ready') === 'host';
    });

    await expect(page.getByText('Quick Server Setup')).toBeVisible();

    // Walk Quick Server Setup into Standalone Mode
    await page.getByLabel('Server Name').fill('Liberty Test RP');
    await page.getByRole('button', { name: 'Create Server' }).click();
    await page.getByRole('button', { name: 'Skip (Use Without Key)' }).click();
    await expect(
      page.getByText('Ready to use without an ER:LC key. You can add one anytime in Settings.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Open Manager' }).click();

    // Verify Manager clean state across widescreen viewport
    await page.setViewportSize({ width: 1366, height: 820 });
    await expect(page.getByText('Waiting for ER:LC Feed')).toBeVisible();
    await expect(page.getByText('0 / 0')).toBeVisible();

    await page.getByRole('button', { name: 'Map Sync' }).click();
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
