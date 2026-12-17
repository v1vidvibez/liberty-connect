import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronExecutablePath = require('electron') as string;

test('Phone onboarding, PIN lock/unlock, Calculator, Private 911, Custom App sandbox, and Map camera persistence', async () => {
  const repoRoot = path.resolve(process.cwd());
  const mainEntry = path.join(repoRoot, 'apps', 'phone', 'out', 'main', 'index.js');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-phone-e2e-'));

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

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  try {
    const page = await electronApp.firstWindow();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 440, height: 840 });
    await page.waitForFunction(() => {
      const el = document.getElementById('status');
      return el !== null && (el.textContent ?? '').startsWith('Ready (phone');
    });

    // 1. Onboarding
    await expect(page.getByText('Welcome to Liberty Connect Phone')).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(
      page.getByText('Screen lock only — does not provide full-disk encryption.'),
    ).toBeVisible();
    await page.getByLabel('Local PIN (4–8 digits)').fill('1234');
    await page.getByLabel('Confirm PIN').fill('1234');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Skip for Standalone Use' }).click();
    await page.getByRole('button', { name: 'Finish & Launch Phone' }).click();

    // 2. Lock & Unlock
    await page.getByTestId('lock-phone-btn').click();
    await expect(page.getByText('Liberty Connect Locked')).toBeVisible();
    await page.getByLabel('Enter PIN').fill('9999');
    await page.getByLabel('Enter PIN').press('Enter');
    await expect(page.getByText('Incorrect PIN.')).toBeVisible();
    await page.getByLabel('Enter PIN').fill('1234');
    await page.getByLabel('Enter PIN').press('Enter');
    await expect(page.getByTestId('app-tile-calculator')).toBeVisible();

    // 3. Calculator
    await page.getByTestId('app-tile-calculator').click();
    await page.getByLabel('Calculator expression').fill('(12+8)*3');
    await page.getByLabel('Calculator expression').press('Enter');
    await expect(page.getByTestId('calc-result')).toHaveText('60');
    await page.getByTestId('app-back-home').click();

    // 4. Private 911
    await page.getByTestId('app-tile-emergency911').click();
    await expect(
      page.getByText('Private roleplay companion 911 — not a real-world emergency service.'),
    ).toBeVisible();
    await page.getByLabel('Description').fill('Disabled vehicle near Downtown Plaza');
    await page.getByRole('button', { name: 'Send 911 Request' }).click();
    await expect(page.getByText('Disabled vehicle near Downtown Plaza')).toBeVisible();
    await page.getByTestId('app-back-home').click();

    // 5. Wallet / RP
    await page.getByTestId('app-tile-wallet').click();
    await expect(
      page.getByText('Companion Roleplay Points — not Roblox Robux or real currency.'),
    ).toBeVisible();
    await page.getByTestId('app-back-home').click();

    // 6. Custom App Creator + Sandboxed iframe
    await page.getByTestId('app-tile-store').click();
    await page.getByRole('button', { name: 'Generate Copy-Ready AI Prompt' }).click();
    await expect(page.getByLabel('Generated AI prompt')).toContainText('id="lc-manifest"');
    await page.getByRole('button', { name: 'Paste / Import .lcapp.html' }).click();
    const lcapp = `<!doctype html><html><body><script type="application/json" id="lc-manifest">${JSON.stringify({
      schemaVersion: 1,
      appId: 'shift-notes',
      name: 'Shift Notes',
      version: '1.0.0',
      author: 'Tester',
      description: 'Sandboxed mini-app',
      permissions: ['storage.local'],
      approvedDomains: [],
      storageQuotaBytes: 65536,
    })}</script><h1>Sandboxed Mini-App</h1></body></html>`;
    await page.getByLabel('Paste .lcapp.html source').fill(lcapp);
    await page.getByRole('button', { name: 'Validate & Install' }).click();
    await page.getByRole('button', { name: 'Launch Sandboxed' }).click();
    const iframe = page.getByTestId('custom-app-sandbox-iframe');
    await expect(iframe).toBeVisible();
    const sandboxAttr = await iframe.getAttribute('sandbox');
    expect(sandboxAttr).toBe('allow-scripts');
    expect(sandboxAttr).not.toContain('allow-same-origin');
    await page.getByTestId('app-back-home').click();

    // 7. Maps: Unverified banner + Manual Drag/Zoom persistence across live telemetry + Widescreen
    await page.getByTestId('app-tile-maps').click();
    await expect(page.getByTestId('map-unverified-banner')).toBeVisible();
    const viewport = page.getByTestId('map-viewport');
    await expect(viewport).toHaveAttribute('data-camera-mode', 'follow');

    await page.getByTestId('map-zoom-in').click();
    await page.getByTestId('map-pan-east').click();
    await expect(viewport).toHaveAttribute('data-camera-mode', 'manual');
    const zoomAfterManual = await viewport.getAttribute('data-camera-zoom');
    const centerAfterManual = await viewport.getAttribute('data-camera-center');

    // Push repeated live telemetry ticks -> zoom and pan MUST NOT reset
    await page.evaluate(() => {
      for (let i = 0; i < 5; i += 1) {
        window.dispatchEvent(
          new CustomEvent('lc:test-telemetry-tick', { detail: { u: 250 + i * 80, v: 400 } }),
        );
      }
    });
    await expect(viewport).toHaveAttribute('data-camera-mode', 'manual');
    await expect(viewport).toHaveAttribute('data-camera-zoom', zoomAfterManual!);
    await expect(viewport).toHaveAttribute('data-camera-center', centerAfterManual!);

    // Verify widescreen viewport and Recenter button
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByTestId('map-recenter').click();
    await expect(viewport).toHaveAttribute('data-camera-mode', 'follow');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await electronApp.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
