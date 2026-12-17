import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ErrorCode,
  HOST_LIVE_BANNER,
  InMemoryStateStore,
  ProtocolError,
} from '@liberty-connect/protocol';
import { TabletController } from '../../apps/tablet/src/main/tabletController.js';
import { TabletSecretVault, type DiskAdapter } from '../../apps/tablet/src/main/tabletVault.js';

function createMemoryVault(encryptionAvailable = true): {
  vault: TabletSecretVault;
  files: Map<string, Uint8Array>;
} {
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
  const vault = new TabletSecretVault({
    safeStorage: {
      isEncryptionAvailable: () => encryptionAvailable,
      encryptString: (p) => Buffer.from(`ENC:${p}`, 'utf8'),
      decryptString: (b) => Buffer.from(b).toString('utf8').replace(/^ENC:/, ''),
    },
    disk,
  });
  return { vault, files };
}

describe('Tablet Secret Vault, RBAC Enforcement & Fire/EMS Isolation', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  function makeDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-tab-unit-'));
    tempDirs.push(dir);
    return dir;
  }

  it('fails closed in TabletSecretVault when OS encryption is unavailable', () => {
    const { vault, files } = createMemoryVault(false);
    vault.setPairingCredentials({
      uid: 'u-leo',
      username: 'DeputyMaya',
      role: 'police',
      pairingToken: 'tab-token-123',
      firebaseConfig: {
        apiKey: 'AIzaSyTest123456',
        authDomain: 'lc.firebaseapp.com',
        databaseURL: 'https://lc.firebaseio.com',
        projectId: 'lc',
        appId: '1:1:web:1',
      },
    });
    expect(vault.getStatus().persistenceMode).toBe('memory_only');
    expect(vault.getPairingCredentials()?.pairingToken).toBe('tab-token-123');
    expect(files.size).toBe(0);
  });

  it('denies civilians across ALL MDT, CAD, Records, Unit Status, and Command endpoints', async () => {
    const dir = makeDir();
    const store = new InMemoryStateStore({ now: () => 1_000_000 });
    const ctrl = new TabletController({
      userDataDir: dir,
      vault: createMemoryVault().vault,
      store,
      initialIdentity: { uid: 'u-civ', username: 'CivAlex', role: 'civilian' },
    });

    const snap = await ctrl.getSnapshot();
    expect(snap.accessDenied).toBe(true);
    expect(snap.denialReason).toContain('Authorized Responders Only');
    expect(snap.incidents).toEqual([]);
    expect(snap.records).toEqual([]);

    await expect(ctrl.setUnitStatus('Available')).rejects.toMatchObject({
      code: ErrorCode.E_FORBIDDEN,
    });
    await expect(
      ctrl.createRecord({ kind: 'bolo', title: 'Test', subject: 'Plate1', details: 'x' }),
    ).rejects.toMatchObject({ code: ErrorCode.E_FORBIDDEN });
    await expect(ctrl.listRecords()).rejects.toMatchObject({ code: ErrorCode.E_FORBIDDEN });
    await expect(ctrl.submitCommandRequest(':h Hello')).rejects.toMatchObject({
      code: ErrorCode.E_FORBIDDEN,
    });
  });

  it('isolates Fire/EMS from Police Records/BOLOs, Police-only CAD calls, and remote commands', async () => {
    const dir = makeDir();
    const store = new InMemoryStateStore({ now: () => 1_000_000 });
    const ctrl = new TabletController({
      userDataDir: dir,
      vault: createMemoryVault().vault,
      store,
      initialIdentity: { uid: 'u-ems', username: 'MedicTaylor', role: 'fire_ems' },
    });

    await ctrl.seedOrCreateIncident({
      incidentId: 'inc-pol-only',
      reporterUid: 'civ-1',
      reporterUsername: 'Caller1',
      targetService: 'police',
      category: 'Robbery',
      description: 'Bank alarm',
    });
    await ctrl.seedOrCreateIncident({
      incidentId: 'inc-fire-only',
      reporterUid: 'civ-2',
      reporterUsername: 'Caller2',
      targetService: 'fire_ems',
      category: 'Medical',
      description: 'Injury at park',
    });

    const snap = await ctrl.getSnapshot();
    expect(snap.accessDenied).toBe(false);
    expect(snap.incidents.map((i) => i.incidentId)).toEqual(['inc-fire-only']);

    await expect(ctrl.advanceIncident('inc-pol-only', 'acknowledge')).rejects.toThrow(
      ProtocolError,
    );
    await expect(
      ctrl.createRecord({ kind: 'person', title: 'P', subject: 'S', details: 'D' }),
    ).rejects.toMatchObject({ code: ErrorCode.E_FORBIDDEN });
    await expect(ctrl.submitCommandRequest(':h Test')).rejects.toMatchObject({
      code: ErrorCode.E_FORBIDDEN,
    });

    // Fire/EMS CAN update own unit status & advance Fire/EMS incident
    await ctrl.setUnitStatus('En Route');
    const updatedInc = await ctrl.advanceIncident('inc-fire-only', 'accept');
    expect(updatedInc.status).toBe('accepted');
    expect(updatedInc.assignedUnitName).toBe('MedicTaylor');
  });
});

describe('Police MDT CAD Workflow, Records/BOLO Edit History & Command Honesty', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('executes full CAD lifecycle with audit timestamps, Records CRUD + immutable history, and 3-state command honesty', async () => {
    let nowMs = 5_000_000;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-tab-pol-'));
    tempDirs.push(dir);

    const store = new InMemoryStateStore({ now: () => nowMs });
    const ctrl = new TabletController({
      userDataDir: dir,
      vault: createMemoryVault().vault,
      store,
      initialIdentity: { uid: 'u-leo', username: 'DeputyJordan', role: 'police' },
      now: () => nowMs,
    });

    await ctrl.seedOrCreateIncident({
      incidentId: 'cad-1',
      reporterUid: 'civ-1',
      reporterUsername: 'CallerSam',
      targetService: 'police',
      category: 'Traffic Stop Assist',
      description: 'Backup requested at Hwy 55',
    });

    const actions = [
      'acknowledge',
      'accept',
      'en_route',
      'on_scene',
      'request_assistance',
      'resolve',
      'close',
    ] as const;
    for (const action of actions) {
      nowMs += 1_000;
      await ctrl.advanceIncident('cad-1', action);
    }
    nowMs += 500;
    const finalInc = await ctrl.attachPrivateNote('cad-1', 'Driver cited and released.');
    expect(finalInc.status).toBe('closed');
    expect(finalInc.assignedUnitName).toBe('DeputyJordan');
    expect(finalInc.privateNotes.length).toBe(1);
    expect(finalInc.auditTrail.length).toBe(9);

    // Records & BOLO CRUD + Edit History + Archive
    const rec = await ctrl.createRecord({
      kind: 'bolo',
      title: 'Stolen Sedan',
      subject: 'ABC-123',
      details: 'Red 4-door sedan last seen near Plaza.',
    });
    nowMs += 1_000;
    const edited = await ctrl.updateRecord(
      rec.recordId,
      { details: 'Spotted heading north on Highway 55.' },
      'Updated direction of travel',
    );
    expect(edited.editHistory).toHaveLength(1);
    expect(edited.editHistory[0]?.editedByUsername).toBe('DeputyJordan');
    expect(edited.editHistory[0]?.summary).toBe('Updated direction of travel');

    const archived = await ctrl.archiveRecord(rec.recordId, true);
    expect(archived.archived).toBe(true);
    expect(archived.editHistory).toHaveLength(2);

    // Command honesty & Standby gating
    await expect(ctrl.submitCommandRequest(':h Unit 4 responding')).rejects.toMatchObject({
      code: ErrorCode.E_HOST_OFFLINE,
    });

    ctrl.setHostBridgeStatus({
      status: 'live',
      bannerText: HOST_LIVE_BANNER,
      lastHeartbeatAt: nowMs,
      lastSyncAt: nowMs,
    });

    await expect(ctrl.submitCommandRequest(':h line1\n:ban all')).rejects.toMatchObject({
      code: ErrorCode.E_SCHEMA,
    });
    await expect(ctrl.submitCommandRequest(':shutdown')).rejects.toMatchObject({
      code: ErrorCode.E_FORBIDDEN,
    });

    const receipt = await ctrl.submitCommandRequest(':h Unit 4 responding');
    expect(receipt.apiAccepted).toBe(true);
    expect(receipt.observedInCommandLog).toBe(false);
    expect(receipt.inGameVisibleEffectVerified).toBe(false);

    const observed = ctrl.markCommandObservedInLog(receipt.receiptId);
    expect(observed.observedInCommandLog).toBe(true);
    expect(observed.inGameVisibleEffectVerified).toBe(false);

    const confirmed = ctrl.confirmCommandEffectManually(receipt.receiptId);
    expect(confirmed.inGameVisibleEffectVerified).toBe(true);
  });
});
