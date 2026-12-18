import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronExecutablePath = require('electron') as string;

test('Phone fold toggle, pull-up PIN unlock, 911 Dispatch, Wallet, Custom App sandbox, and Map camera persistence', async () => {
  test.setTimeout(180_000);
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

    await page.waitForFunction(() => {
      const el = document.getElementById('status');
      return el !== null && el.getAttribute('data-app-ready') === 'phone';
    });

    // Bottom HUD pill is removed; only the outside fold toggle button remains.
    await expect(page.getByLabel('Hinge angle')).toHaveCount(0);
    const foldToggle = page.getByTestId('fold-toggle-btn');
    await expect(foldToggle).toBeVisible();

    const wide = page.locator('[data-os="wide"]');
    const narrow = page.locator('[data-os="narrow"]');
    await expect(wide).toBeVisible({ timeout: 20_000 });

    // 0. Fold & unfold via outside-the-phone toggle button
    await foldToggle.click();
    await expect(narrow).toBeVisible({ timeout: 10_000 });
    await foldToggle.click();
    await expect(wide).toBeVisible({ timeout: 10_000 });

    // 1. Unlock Lock Screen by swiping up (no PIN configured yet)
    const swipeUpOnLock = async () => {
      const lockEl = wide.locator('[data-lock]');
      await expect(lockEl).toBeVisible();
      const lockBox = await lockEl.boundingBox();
      expect(lockBox).not.toBeNull();
      const startX = lockBox!.x + lockBox!.width / 2;
      const startY = lockBox!.y + lockBox!.height * 0.72;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX, startY - 140, { steps: 2 });
      await page.mouse.up();
    };

    await swipeUpOnLock();

    const settingsTile = wide.locator('[data-tile][data-app="Settings"]').first();
    await expect(settingsTile).toBeVisible();

    // 2. Settings -> Verify iOS 27 About, Software Update, scrolling (unfolded & folded), configure PIN + Lock
    await settingsTile.click();
    await expect(
      wide.getByText('Screen lock only — does not provide full-disk encryption.'),
    ).toBeVisible();

    await wide.getByRole('button', { name: /General/i }).first().click();
    await wide.getByRole('button', { name: /About/i }).first().click();
    await expect(wide.getByText('iOS 27').first()).toBeVisible();
    await wide.getByRole('button', { name: /General/i }).first().click();
    await wide.getByRole('button', { name: /Software Update/i }).first().click();
    await expect(wide.getByTestId('software-update-uptodate')).toBeVisible();
    await expect(wide.getByTestId('check-updates-btn')).toBeVisible();
    await wide.getByRole('button', { name: /General/i }).first().click();
    await wide.getByRole('button', { name: /Server & Pairing/i }).first().click();
    await expect(
      wide.getByText('Screen lock only — does not provide full-disk encryption.'),
    ).toBeVisible();

    // Verify clicking HomeBar goes back home and App Switcher button opens the close-app menu
    await wide.locator('[data-homebar]').last().click();
    await expect(settingsTile).toBeVisible();
    await wide.getByTestId('app-switcher-btn').click();
    await expect(wide.getByTestId('switcher-close-Settings')).toBeVisible();
    await expect(wide.getByTestId('switcher-close-all')).toBeVisible();
    await wide.locator('[data-switcher]').click({ position: { x: 24, y: 24 } });
    await settingsTile.click();
    await expect(
      wide.getByText('Screen lock only — does not provide full-disk encryption.'),
    ).toBeVisible();

    const getScrollTarget = async (osScope: 'wide' | 'narrow') =>
      page.evaluate((scope) => {
        const appEl = document.querySelector(`[data-os="${scope}"] [data-app="Settings"]:not([data-tile])`);
        if (!appEl) return null;
        const scrollers = [...appEl.querySelectorAll<HTMLElement>('*')].filter((el) => {
          const s = getComputedStyle(el);
          return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2;
        });
        const target = scrollers[scrollers.length - 1];
        if (!target) return null;
        const r = target.getBoundingClientRect();
        return {
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          scrollTop: target.scrollTop,
        };
      }, osScope);

    const wideTarget = await getScrollTarget('wide');
    expect(wideTarget).not.toBeNull();
    await page.mouse.move(wideTarget!.x, wideTarget!.y);
    await page.mouse.wheel(0, 240);
    await page.waitForFunction(() => {
      const appEl = document.querySelector('[data-os="wide"] [data-app="Settings"]:not([data-tile])');
      if (!appEl) return false;
      return [...appEl.querySelectorAll<HTMLElement>('*')].some(
        (el) =>
          (getComputedStyle(el).overflowY === 'auto' || getComputedStyle(el).overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 2 &&
          el.scrollTop > 0,
      );
    });

    await foldToggle.click();
    await expect(narrow).toBeVisible({ timeout: 10_000 });
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('[data-os="narrow"]')!).pointerEvents === 'auto',
      { timeout: 10_000 },
    );
    const narrowBoxBefore = await narrow.boundingBox();
    const narrowTarget = await getScrollTarget('narrow');
    expect(narrowTarget).not.toBeNull();
    await page.mouse.move(narrowTarget!.x, narrowTarget!.y);
    await page.mouse.wheel(0, 240);
    await page.waitForFunction(() => {
      const appEl = document.querySelector('[data-os="narrow"] [data-app="Settings"]:not([data-tile])');
      if (!appEl) return false;
      return [...appEl.querySelectorAll<HTMLElement>('*')].some(
        (el) =>
          (getComputedStyle(el).overflowY === 'auto' || getComputedStyle(el).overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 2 &&
          el.scrollTop > 0,
      );
    });
    // Wheeling outside the screen should NOT zoom the 3D phone camera
    await page.mouse.move(10, 240);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(400);
    const narrowBoxAfter = await narrow.boundingBox();
    expect(Math.abs((narrowBoxAfter?.width ?? 0) - (narrowBoxBefore?.width ?? 0))).toBeLessThan(2);

    await foldToggle.click();
    await expect(wide).toBeVisible({ timeout: 10_000 });

    await wide.getByLabel('Local PIN (4–8 digits)').fill('1234');
    await wide.getByLabel('Confirm PIN').fill('1234');
    await wide.getByRole('button', { name: 'Save PIN' }).click();
    await expect(wide.getByText('PIN updated.')).toBeVisible();

    await wide.getByTestId('lock-phone-btn').click();
    await expect(wide.locator('[data-lock]')).toBeVisible();
    await expect(wide.getByTestId('passcode-screen')).toHaveCount(0);

    // Pull up on lock screen to reveal Apple-style Passcode keypad
    await swipeUpOnLock();
    const passcodeScreen = wide.getByTestId('passcode-screen');
    await expect(passcodeScreen).toBeVisible();
    await expect(passcodeScreen.getByText('Enter Passcode')).toBeVisible();

    for (let i = 0; i < 4; i += 1) {
      await wide.getByTestId('pin-key-9').click();
    }
    await expect(wide.getByTestId('pin-error')).toHaveText('Incorrect Passcode');
    await expect(wide.getByTestId('pin-key-1')).toBeEnabled();

    for (const digit of ['1', '2', '3', '4']) {
      await wide.getByTestId(`pin-key-${digit}`).click();
    }

    const phoneTile = wide.locator('[data-tile][data-app="Phone"]').first();
    await expect(phoneTile).toBeVisible({ timeout: 10_000 });

    // 3. Phone -> 911 Dispatch
    await phoneTile.click();
    await wide.getByRole('button', { name: 'Open 911 Dispatch' }).click();
    await expect(
      wide.getByText('Private roleplay companion 911 — not a real-world emergency service.'),
    ).toBeVisible();
    await wide.getByLabel('Description').fill('Disabled vehicle near Downtown Plaza');
    await wide.getByRole('button', { name: 'Send 911 Request' }).click();
    await expect(wide.getByLabel('Description')).toHaveValue('');
    await expect(wide.getByText('Disabled vehicle near Downtown Plaza')).toBeVisible();
    await page.keyboard.press('Escape');

    // 4. Wallet / RP
    const walletTile = wide.locator('[data-tile][data-app="Wallet"]').first();
    await expect(walletTile).toBeVisible();
    await walletTile.click();
    await expect(
      wide.getByText('Companion Roleplay Points — not Roblox Robux or real currency.'),
    ).toBeVisible();
    await page.keyboard.press('Escape');

    // 5. App Store (No AI creator on Phone) -> Import .lcapp.html -> Real Home Screen App -> Sandboxed launch
    const storeTile = wide.locator('[data-tile][data-app="App Store"]').first();
    await expect(storeTile).toBeVisible();
    await storeTile.click();
    await expect(page.getByText('Generate Copy-Ready AI Prompt')).toHaveCount(0);
    await wide.getByRole('button', { name: 'Import .lcapp.html' }).first().click();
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
    await wide.getByLabel('Paste .lcapp.html source').fill(lcapp);
    await wide.getByRole('button', { name: 'Validate & Install' }).click();
    await page.keyboard.press('Escape');

    const customTile = wide.getByTestId('custom-app-tile-shift-notes');
    await expect(customTile).toBeVisible();
    await customTile.click();
    const iframe = wide.getByTestId('custom-app-sandbox-iframe');
    await expect(iframe).toBeVisible();
    const sandboxAttr = await iframe.getAttribute('sandbox');
    expect(sandboxAttr).toBe('allow-scripts');
    expect(sandboxAttr).not.toContain('allow-same-origin');
    await page.keyboard.press('Escape');

    // 6. Maps: Unverified banner + Manual Drag/Zoom persistence across live telemetry + Widescreen
    const mapsTile = wide.locator('[data-tile][data-app="Maps"]').first();
    await expect(mapsTile).toBeVisible();
    await mapsTile.click();
    await expect(wide.getByTestId('map-unverified-banner')).toBeVisible();
    const viewport = wide.getByTestId('map-viewport');
    await expect(viewport).toHaveAttribute('data-camera-mode', 'follow');

    await wide.getByTestId('map-zoom-in').click();
    await wide.getByTestId('map-pan-east').click();
    await expect(viewport).toHaveAttribute('data-camera-mode', 'manual');
    const zoomAfterManual = await viewport.getAttribute('data-camera-zoom');
    const centerAfterManual = await viewport.getAttribute('data-camera-center');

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

    await page.setViewportSize({ width: 1280, height: 800 });
    await wide.getByTestId('map-recenter').click();
    await expect(viewport).toHaveAttribute('data-camera-mode', 'follow');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await electronApp.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
