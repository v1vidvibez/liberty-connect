import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronExecutablePath = require('electron') as string;

test('Host Setup Wizard, Account Editor, App Studio, and clean-boot Manager Dashboard work with zero errors', async () => {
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

    // 1. Walk Quick Server Setup into Standalone Mode
    await page.getByLabel('Server Name').fill('Liberty Test RP');
    await page.getByRole('button', { name: 'Create Server' }).click();
    await page.getByRole('button', { name: 'Skip (Use Without Key)' }).click();
    await expect(
      page.getByText('Ready to use without an ER:LC key. You can add one anytime in Settings.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Open Manager' }).click();

    // 2. Verify Manager clean state across widescreen viewport
    await page.setViewportSize({ width: 1366, height: 820 });
    await expect(page.getByText('Waiting for ER:LC Feed')).toBeVisible();
    await expect(page.getByText('0 / 0')).toBeVisible();

    // 3. Test Account Editor: create, edit to Sheriff + callsign + wallet, suspend & reactivate
    await page.getByRole('button', { name: 'Accounts & Invites' }).click();
    await page.getByLabel('Roblox Username', { exact: true }).fill('OfficerJordan');
    await page.getByLabel('Callsign').fill('1-L-12');
    await page.getByLabel('Badge #').fill('404');
    await page.getByLabel('Department / Agency').selectOption('pd');
    await page.getByLabel('RP Wallet Balance').fill('1200');
    await page.getByLabel('Notes').fill('Night shift patrol');
    await page.getByTestId('save-account-btn').click();

    const row = page.getByTestId('account-row-OfficerJordan');
    await expect(row).toBeVisible();
    await expect(row).toContainText('1-L-12');
    await expect(row).toContainText('Police (PD)');
    await expect(row).toContainText('$1,200 RP');

    // Edit account to Sheriff with new callsign and wallet
    await row.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Department / Agency').selectOption('sheriff');
    await page.getByLabel('Callsign').fill('2-S-08');
    await page.getByLabel('RP Wallet Balance').fill('2500');
    await page.getByTestId('save-account-btn').click();

    await expect(row).toContainText('Sheriff');
    await expect(row).toContainText('2-S-08');
    await expect(row).toContainText('$2,500 RP');

    // Suspend & reactivate
    await row.getByRole('button', { name: 'Suspend' }).click();
    await expect(row).toContainText('Suspended');
    await row.getByRole('button', { name: 'Reactivate' }).click();
    await expect(row).toContainText('Active');

    // 4. Test App Studio: AI Prompt Generator, Sandbox Preview & Publish
    await page.getByRole('button', { name: 'App Studio' }).click();
    await page.getByLabel('App Name').fill('Shift Log');
    await page.getByLabel('App Idea (Plain English)').fill('Track patrol stops and mileage.');
    await page.getByTestId('generate-ai-prompt-btn').click();

    const promptBox = page.getByTestId('generated-ai-prompt');
    await expect(promptBox).toBeVisible();
    await expect(promptBox).toHaveValue(/id="lc-manifest"/);
    await expect(promptBox).toHaveValue(/"appId": "shift-log"/);

    // Load starter template, verify sandboxed iframe preview, and publish
    await page.getByRole('button', { name: 'Load Starter Template' }).click();
    const previewIframe = page.locator('iframe[title="Custom app sandbox preview"]');
    await expect(previewIframe).toBeVisible();
    await expect(previewIframe).toHaveAttribute('sandbox', 'allow-scripts');

    await page.getByTestId('publish-app-btn').click();
    await expect(page.getByText('Published Phone Store Apps (1)')).toBeVisible();
    await expect(page.getByText('Shift Log', { exact: true })).toBeVisible();

    // 5. Verify Map Sync clean state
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
