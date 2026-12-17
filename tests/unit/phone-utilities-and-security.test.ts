import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyTelemetryTick,
  applyUserPan,
  applyUserZoom,
  createCameraState,
  recenterCamera,
} from '@liberty-connect/map-core';
import { ErrorCode, ProtocolError, parseAndValidateLcAppHtml } from '@liberty-connect/protocol';
import { buildSafeBackup, parseSafeBackup } from '../../apps/phone/src/main/backupService.js';
import { DiskLocalMediaStore } from '../../apps/phone/src/main/localMediaStore.js';
import {
  PhoneSecretVault,
  hashPin,
  verifyPin,
  type DiskAdapter,
} from '../../apps/phone/src/main/securityStore.js';
import { generateLcAppAiPrompt } from '../../apps/phone/src/renderer/utils/aiPromptGenerator.js';
import { evaluateExpression } from '../../apps/phone/src/renderer/utils/calculator.js';

function createValidPng(width = 64, height = 64): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

describe('Phone Safe Calculator Parser (Zero eval / Function)', () => {
  it('evaluates valid mathematical expressions deterministically', () => {
    expect(evaluateExpression('(12+8)*3')).toMatchObject({ ok: true, value: 60, formatted: '60' });
    expect(evaluateExpression('2^3^2')).toMatchObject({ ok: true, value: 512 });
    expect(evaluateExpression('sqrt(144) + abs(-8)')).toMatchObject({ ok: true, value: 20 });
    expect(evaluateExpression('-5.5 + 10.5')).toMatchObject({ ok: true, value: 5 });
  });

  it('rejects injection attempts, division by zero, and malformed syntax', () => {
    expect(evaluateExpression('process.exit(1)').ok).toBe(false);
    expect(evaluateExpression('alert(1)').ok).toBe(false);
    expect(evaluateExpression('1 / 0').ok).toBe(false);
    expect(evaluateExpression('sqrt(-9)').ok).toBe(false);
    expect(evaluateExpression('(1 + 2').ok).toBe(false);
    expect(evaluateExpression('').ok).toBe(false);

    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/phone/src/renderer/utils/calculator.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/\beval\s*\(/);
    expect(src).not.toMatch(/\bnew\s+Function\b/);
  });
});

describe('Phone Secrets Vault, scrypt PIN & Local Media Store', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('hashes and verifies PIN with scrypt + random salt and fails closed in PhoneSecretVault', () => {
    const rec = hashPin('2468');
    expect(verifyPin('2468', rec)).toBe(true);
    expect(verifyPin('9999', rec)).toBe(false);

    const files = new Map<string, Uint8Array>();
    const disk: DiskAdapter = {
      read: (s) => files.get(s) ?? null,
      write: (s, d) => {
        files.set(s, new Uint8Array(d));
      },
      remove: (s) => {
        files.delete(s);
      },
    };
    const vault = new PhoneSecretVault({
      safeStorage: {
        isEncryptionAvailable: () => false,
        encryptString: () => {
          throw new Error('Should not encrypt when unavailable');
        },
        decryptString: () => {
          throw new Error('Should not decrypt');
        },
      },
      disk,
    });

    vault.setPairingCredentials({
      uid: 'u1',
      username: 'Player1',
      pairingToken: 'secret-token',
      firebaseConfig: {
        apiKey: 'AIzaSyTest123456',
        authDomain: 'lc.firebaseapp.com',
        databaseURL: 'https://lc.firebaseio.com',
        projectId: 'lc',
        appId: '1:1:web:1',
      },
    });
    expect(vault.getStatus().persistenceMode).toBe('memory_only');
    expect(vault.getPairingCredentials()?.pairingToken).toBe('secret-token');
    expect(files.size).toBe(0);
  });

  it('validates media magic bytes on DiskLocalMediaStore and supports favorite/rotate/trash/restore', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-media-'));
    tempDirs.push(dir);
    const store = new DiskLocalMediaStore(dir);

    await expect(
      store.saveFromBytes('bad-html', new TextEncoder().encode('<html>fake</html>'), 'Fake PNG'),
    ).rejects.toThrow(ProtocolError);

    const meta = await store.saveFromBytes('good-1', createValidPng(120, 90), 'Patrol Pic');
    expect(meta.mime).toBe('image/png');
    expect(meta.width).toBe(120);
    expect(meta.height).toBe(90);

    expect(store.toggleFavorite('good-1')?.favorite).toBe(true);
    expect(store.rotate('good-1')?.rotationDeg).toBe(90);
    expect(store.softDelete('good-1')?.trashedAt).not.toBeNull();
    expect(store.restore('good-1')?.trashedAt).toBeNull();
    expect(store.permanentDelete('good-1')).toBe(true);
    expect(await store.get('good-1')).toBeNull();
  });
});

describe('Safe Backup Secret Exclusion, AI Prompt Generator & Map Camera', () => {
  it('excludes all PIN hashes, pairing secrets, and Host keys from Backup export & rejects secret injection on import', () => {
    const safeBackup = buildSafeBackup({
      preferences: {
        theme: 'dark',
        textScale: 'default',
        wallpaperId: 'aurora-slate',
        focusMode: false,
        silentMode: false,
        shortcuts: {
          home: 'Alt+H',
          lock: 'Alt+L',
          notifications: 'Alt+N',
          maps: 'Alt+M',
          emergency911: 'Alt+9',
        },
      },
      homeLayout: { appOrder: ['messages', 'maps'], dock: ['messages'], folders: [] },
      contacts: [],
      notes: [{ id: 'n1', title: 'Shift', body: 'Patrol log', updatedAt: 1000 }],
      calendarEvents: [],
      reminders: [],
      mediaIndex: [],
    });

    const json = JSON.stringify(safeBackup);
    expect(json).not.toContain('pinHash');
    expect(json).not.toContain('pairingToken');
    expect(json).not.toContain('serverKey');
    expect(parseSafeBackup(json).notes[0]?.title).toBe('Shift');

    // Injecting any forbidden secret key fails closed on import
    const poisoned = JSON.stringify({ ...safeBackup, pairingToken: 'leaked-token' });
    expect(() => parseSafeBackup(poisoned)).toThrowError(ProtocolError);
    try {
      parseSafeBackup(poisoned);
    } catch (err) {
      expect((err as ProtocolError).code).toBe(ErrorCode.E_FORBIDDEN);
    }
  });

  it('generates .lcapp.html AI prompt with manifest schema, 128 KB limit, and sandbox constraints', () => {
    const prompt = generateLcAppAiPrompt({
      appName: 'Traffic Timer',
      idea: 'Counts traffic stop elapsed seconds.',
      permissions: ['storage.local'],
    });
    expect(prompt).toContain('id="lc-manifest"');
    expect(prompt).toContain('128 KB');
    expect(prompt).toContain('sandbox="allow-scripts"');
    expect(prompt).toContain('official ER:LC API endpoints');

    // Verify a conforming .lcapp.html built from that schema passes protocol parser
    const sample = `<!doctype html><html><body>
      <script type="application/json" id="lc-manifest">${JSON.stringify({
        schemaVersion: 1,
        appId: 'traffic-timer',
        name: 'Traffic Timer',
        version: '1.0.0',
        author: 'Community',
        description: 'Counts traffic stop elapsed seconds.',
        permissions: ['storage.local'],
        approvedDomains: [],
        storageQuotaBytes: 65536,
      })}</script>
      <h1>Traffic Timer</h1></body></html>`;
    const parsed = parseAndValidateLcAppHtml(sample);
    expect(parsed.manifest.appId).toBe('traffic-timer');
    expect(parsed.sandbox).toBe('allow-scripts');
  });

  it('keeps camera pan and zoom locked in manual mode across live telemetry pushes until Recenter', () => {
    let cam = createCameraState({ u: 1024, v: 1024 }, 1);
    cam = applyUserZoom(cam, 2.25);
    cam = applyUserPan(cam, 150, -90);
    expect(cam.mode).toBe('manual');
    const savedCenter = { ...cam.center };

    for (let i = 0; i < 6; i += 1) {
      cam = applyTelemetryTick(cam, { u: 200 + i * 50, v: 300 }, 180);
    }
    expect(cam.mode).toBe('manual');
    expect(cam.zoom).toBe(2.25);
    expect(cam.center).toEqual(savedCenter);

    cam = recenterCamera(cam, { u: 1024, v: 1024 });
    expect(cam.mode).toBe('follow');
  });
});
