import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronExecutablePath = require('electron') as string;

async function launchTabletWithRole(
  role: 'police' | 'fire_ems' | 'civilian',
): Promise<{ app: ElectronApplication; userDataDir: string }> {
  const repoRoot = path.resolve(process.cwd());
  const mainEntry = path.join(repoRoot, 'apps', 'tablet', 'out', 'main', 'index.js');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `lc-tablet-${role}-`));

  const childEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k === 'ELECTRON_RUN_AS_NODE' || v === undefined) continue;
    childEnv[k] = v;
  }
  childEnv.LIBERTY_CONNECT_USER_DATA = userDataDir;
  childEnv.LIBERTY_CONNECT_HEADLESS = '1';
  childEnv.LIBERTY_CONNECT_TABLET_TEST_ROLE = role;

  const app = await electron.launch({
    executablePath: electronExecutablePath,
    args: [mainEntry],
    env: childEnv,
  });
  return { app, userDataDir };
}

test('Police MDT workflow, Records/BOLO edit history, Officer Tools Standby honesty & Map camera persistence', async () => {
  const { app, userDataDir } = await launchTabletWithRole('police');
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

    await page.setViewportSize({ width: 960, height: 700 });
    await page.waitForFunction(() => {
      const el = document.getElementById('status');
      return el !== null && el.getAttribute('data-app-ready') === 'tablet';
    });

    // Auto-detected PD department icon & header, zero /MDT • ESC CLOSE legend
    await expect(page.getByTestId('dept-active-icon')).toHaveAttribute('data-agency', 'pd');
    await expect(page.getByText('POLICE MDT')).toBeVisible();
    await expect(page.getByText('/MDT • ESC CLOSE')).toHaveCount(0);

    // Companion-only unit status selector
    await page.getByLabel('Unit Status (Companion-only)').selectOption('En Route');
    await expect(page.getByLabel('Unit Status (Companion-only)')).toHaveValue('En Route');

    // Full CAD workflow
    await expect(page.getByText('CAD Detail: Reckless Driving')).toBeVisible();
    await page.getByRole('button', { name: 'Acknowledge' }).click();
    await expect(page.getByTestId('cad-selected-status')).toHaveText('acknowledged');
    await page.getByRole('button', { name: 'Accept' }).click();
    await page.getByRole('button', { name: 'En Route' }).click();
    await page.getByRole('button', { name: 'On Scene' }).click();
    await page.getByRole('button', { name: 'Request Assistance' }).click();
    await page.getByLabel('Private RP note').fill('Suspect vehicle stopped on shoulder.');
    await page.getByRole('button', { name: 'Attach Note' }).click();
    await expect(page.getByText('Suspect vehicle stopped on shoulder.')).toBeVisible();
    await page.getByRole('button', { name: 'Push to Map' }).click();
    await page.getByRole('button', { name: 'Resolve' }).click();
    await expect(page.getByTestId('cad-selected-status')).toHaveText('resolved');

    // Records & BOLO CRUD + permanent disclaimer + edit history
    await page.getByTestId('tab-records').click();
    await expect(page.getByTestId('records-rp-banner')).toContainText(
      'Local companion roleplay records',
    );
    await page.getByLabel('Record title').fill('Wanted Black SUV');
    await page.getByLabel('Record subject or plate').fill('XYZ-987');
    await page.getByLabel('Record details').fill('Fled traffic stop near Liberty Blvd.');
    await page.getByRole('button', { name: 'Save Record' }).click();
    await expect(page.getByText('Wanted Black SUV')).toBeVisible();

    await page.getByRole('button', { name: 'Edit' }).first().click();
    await page.getByLabel('Edit summary').fill('Confirmed plate XYZ-987');
    await page.getByRole('button', { name: 'Commit Edit' }).click();
    await expect(page.getByText(/Confirmed plate XYZ-987/)).toBeVisible();

    // Officer Tools & Standby Command notice
    await page.getByTestId('tab-tools').click();
    await expect(page.getByTestId('commands-standby-notice')).toBeVisible();

    // Compact Map Panel: Unverified banner + manual camera persistence across widescreen & ticks
    await page.setViewportSize({ width: 1366, height: 820 });
    await expect(page.getByTestId('tablet-map-unverified')).toBeVisible();
    const mapViewport = page.getByTestId('tablet-map-viewport');
    await page.getByTestId('tablet-map-zoom-in').click();
    await page.getByTestId('tablet-map-pan').click();
    await expect(mapViewport).toHaveAttribute('data-camera-mode', 'manual');
    const zoom = await mapViewport.getAttribute('data-camera-zoom');
    const center = await mapViewport.getAttribute('data-camera-center');

    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('lc:test-telemetry-tick', { detail: { u: 300, v: 400 } }));
      window.dispatchEvent(new CustomEvent('lc:test-telemetry-tick', { detail: { u: 500, v: 600 } }));
    });
    await expect(mapViewport).toHaveAttribute('data-camera-zoom', zoom!);
    await expect(mapViewport).toHaveAttribute('data-camera-center', center!);

    await page.getByTestId('tablet-map-recenter').click();
    await expect(mapViewport).toHaveAttribute('data-camera-mode', 'follow');

    // Sign Out returns cleanly to MDT Responder Sign-In screen (no department spoofing dropdown)
    await page.getByTestId('tablet-sign-out').click();
    await expect(page.getByTestId('tablet-signin-screen')).toBeVisible();
    await expect(page.getByLabel('Department Role')).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('Fire/EMS Dispatch view hides Police Records & Commands', async () => {
  const { app, userDataDir } = await launchTabletWithRole('fire_ems');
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

    await page.waitForFunction(() => {
      const el = document.getElementById('status');
      return el !== null && el.getAttribute('data-app-ready') === 'tablet';
    });

    await expect(page.getByTestId('dept-active-icon')).toHaveAttribute('data-agency', 'fire');
    await expect(page.getByText('FIRE DISPATCH')).toBeVisible();
    await expect(page.getByText('Fire / EMS Dispatch')).toBeVisible();
    await expect(page.getByText('/MDT • ESC CLOSE')).toHaveCount(0);
    await expect(page.getByText('CAD Detail: Structure Smoke')).toBeVisible();
    await expect(page.getByText('Reckless Driving')).toHaveCount(0);
    await expect(page.getByTestId('tab-records')).toHaveCount(0);

    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByTestId('cad-selected-status')).toHaveText('accepted');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('Civilian role fails closed with Access Denied screen on Tablet', async () => {
  const { app, userDataDir } = await launchTabletWithRole('civilian');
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

    await page.waitForFunction(() => {
      const el = document.getElementById('status');
      return el !== null && el.getAttribute('data-app-ready') === 'tablet';
    });

    await expect(page.getByTestId('tablet-access-denied')).toBeVisible();
    await expect(page.getByText('Authorized Responders Only — Access Denied')).toBeVisible();
    await expect(page.getByTestId('tab-dispatch')).toHaveCount(0);
    await expect(page.getByTestId('tab-records')).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
