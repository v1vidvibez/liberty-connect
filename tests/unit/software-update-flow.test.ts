import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MapGuideSchema } from '@liberty-connect/map-core';
import {
  InMemoryStateStore,
  ProtocolError,
  RtdbPaths,
  SoftwareUpdateReleaseSchema,
  type ActorContext,
  type SoftwareUpdateRelease,
} from '@liberty-connect/protocol';
import { HostController } from '../../apps/host/src/main/hostController.js';
import { HostSecretVault } from '../../apps/host/src/main/vault.js';
import { DiskLocalMediaStore } from '../../apps/phone/src/main/localMediaStore.js';
import { PhoneController } from '../../apps/phone/src/main/phoneStore.js';
import { PhoneSecretVault, PinLockDiskStore } from '../../apps/phone/src/main/securityStore.js';

function createMemoryDisk() {
  const files = new Map<string, Uint8Array>();
  return {
    read: (slot: string) => files.get(slot) ?? null,
    write: (slot: string, data: Uint8Array) => {
      files.set(slot, new Uint8Array(data));
    },
    remove: (slot: string) => {
      files.delete(slot);
    },
  };
}

describe('Software Update Schema, RBAC, and Host -> Phone Rollout Flow', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates SoftwareUpdateReleaseSchema and rejects insecure HTTP bundleUrl or bad sha256', () => {
    const valid = SoftwareUpdateReleaseSchema.parse({
      releaseId: 'ios-27.1-27b100',
      version: 'iOS 27.1',
      buildNumber: '27B100',
      title: 'Liberty Connect Phone 27.1',
      releaseNotes: 'Fixes and OTA rollout.',
      sizeLabel: '4.2 MB',
      bundleUrl: 'https://updates.example.com/phone-ota-bundle.json',
      bundleSha256: 'a'.repeat(64),
      publishedBy: 'Liberty Connect',
      publishedAt: 1_750_000_000_000,
    });
    expect(valid.version).toBe('iOS 27.1');

    expect(() =>
      SoftwareUpdateReleaseSchema.parse({
        releaseId: 'bad-http',
        version: 'iOS 27.1',
        buildNumber: '27B100',
        title: 'Bad URL',
        bundleUrl: 'http://updates.example.com/bundle.json',
        publishedAt: 1_750_000_000_000,
      }),
    ).toThrow();

    expect(() =>
      SoftwareUpdateReleaseSchema.parse({
        releaseId: 'bad-sha',
        version: 'iOS 27.1',
        buildNumber: '27B100',
        title: 'Bad Hash',
        bundleSha256: 'not-a-sha256',
        publishedAt: 1_750_000_000_000,
      }),
    ).toThrow();
  });

  it('enforces RBAC on global/softwareUpdates and public/softwareUpdate', async () => {
    const store = new InMemoryStateStore();
    const hostActor: ActorContext = { uid: 'host-1', role: 'owner_host', isHost: true };
    const phoneActor: ActorContext = { uid: 'phone-1', role: 'civilian', isHost: false };

    const release: SoftwareUpdateRelease = {
      releaseId: 'ios-27.1-27b100',
      version: 'iOS 27.1',
      buildNumber: '27B100',
      title: 'Phone 27.1',
      releaseNotes: 'Initial OTA test',
      sizeLabel: '8.0 MB',
      publishedBy: 'Liberty Connect',
      publishedAt: 1_750_000_000_000,
    };

    await store.set(hostActor, RtdbPaths.globalSoftwareUpdate(), release);
    const readByPhone = await store.get<SoftwareUpdateRelease>(
      phoneActor,
      RtdbPaths.globalSoftwareUpdate(),
    );
    expect(readByPhone?.releaseId).toBe('ios-27.1-27b100');

    await expect(
      store.set(phoneActor, RtdbPaths.publicSoftwareUpdate(), release),
    ).rejects.toThrowError(ProtocolError);

    await store.set(hostActor, RtdbPaths.publicSoftwareUpdate(), release);
    const publicRead = await store.get<SoftwareUpdateRelease>(
      phoneActor,
      RtdbPaths.publicSoftwareUpdate(),
    );
    expect(publicRead?.version).toBe('iOS 27.1');
  });

  it('propagates developer release to Host, lets Host approve for Phones, and updates Phone from iOS 27', async () => {
    const phoneDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-phone-upd-'));
    tempDirs.push(phoneDir);

    const store = new InMemoryStateStore();
    const guideRaw = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'assets/map/starter-guide.json'), 'utf8'),
    ) as unknown;
    const guide = MapGuideSchema.parse(guideRaw);

    const hostVault = new HostSecretVault({
      safeStorage: {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.alloc(0),
        decryptString: () => '',
      },
      disk: createMemoryDisk(),
    });

    const host = new HostController({
      vault: hostVault,
      store,
      guide,
      hostUid: 'host-owner',
      now: () => 1_750_000_100_000,
    });

    const phoneVault = new PhoneSecretVault({
      safeStorage: {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.alloc(0),
        decryptString: () => '',
      },
      disk: createMemoryDisk(),
    });
    const phone = new PhoneController({
      userDataDir: phoneDir,
      pinStore: new PinLockDiskStore(phoneDir),
      vault: phoneVault,
      mediaStore: new DiskLocalMediaStore(phoneDir),
      now: () => 1_750_000_200_000,
    });

    // Baseline phone version is iOS 27
    expect(phone.getSnapshot().softwareUpdate.installedVersion).toBe('iOS 27');
    expect(phone.getSnapshot().softwareUpdate.updateAvailable).toBe(false);

    // Developer publishes update to global feed
    const devRelease: SoftwareUpdateRelease = {
      releaseId: 'ios-27.1-27b101',
      version: 'iOS 27.1',
      buildNumber: '27B101',
      title: 'iOS 27.1 Companion Update',
      releaseNotes: 'Smoother passcode animation and OTA support.',
      sizeLabel: '9.4 MB',
      publishedBy: 'Liberty Connect',
      publishedAt: 1_750_000_050_000,
    };
    await store.set(host.getHostActor(), RtdbPaths.globalSoftwareUpdate(), devRelease);

    const hostSnapBefore = await host.getSnapshot();
    expect(hostSnapBefore.globalSoftwareUpdate?.releaseId).toBe('ios-27.1-27b101');
    expect(hostSnapBefore.publishedSoftwareUpdate).toBeNull();

    // Host clicks "Update Server & Send to Phones"
    const approved = await host.approveAndPublishSoftwareUpdate();
    expect(approved.approvedByHostAt).toBe(1_750_000_100_000);

    const hostSnapAfter = await host.getSnapshot();
    expect(hostSnapAfter.publishedSoftwareUpdate?.releaseId).toBe('ios-27.1-27b101');

    // Phone receives public/softwareUpdate sync
    const phoneActor: ActorContext = { uid: 'player-1', role: 'civilian', isHost: false };
    const syncedRelease = await store.get<SoftwareUpdateRelease>(
      phoneActor,
      RtdbPaths.publicSoftwareUpdate(),
    );
    phone.applyCloudSync({ availableUpdate: syncedRelease });

    const beforeInstall = phone.getSnapshot();
    expect(beforeInstall.softwareUpdate.updateAvailable).toBe(true);
    expect(beforeInstall.softwareUpdate.availableUpdate?.version).toBe('iOS 27.1');

    // Phone user clicks Update Now in Settings > General > Software Update
    phone.completeSoftwareUpdateInstall(beforeInstall.softwareUpdate.availableUpdate!, null);
    const afterInstall = phone.getSnapshot();
    expect(afterInstall.softwareUpdate.installedVersion).toBe('iOS 27.1');
    expect(afterInstall.softwareUpdate.installedBuild).toBe('27B101');
    expect(afterInstall.softwareUpdate.updateAvailable).toBe(false);
    expect(afterInstall.softwareUpdate.history[0]?.releaseId).toBe('ios-27.1-27b101');
  });
});
