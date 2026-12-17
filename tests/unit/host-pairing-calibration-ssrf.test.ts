import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MapGuideSchema, type MapGuide } from '@liberty-connect/map-core';
import {
  EphemeralMediaRelayService,
  ErrorCode,
  HOST_STANDBY_BANNER,
  InMemoryLocalMediaStore,
  InMemoryStateStore,
  ProtocolError,
  RtdbPaths,
  type ActorContext,
  type HostBridgeStatus,
} from '@liberty-connect/protocol';
import { HostController } from '../../apps/host/src/main/hostController.js';
import { fetchForCustomApp } from '../../apps/host/src/main/ssrfProxy.js';
import { HostSecretVault, type VaultDiskAdapter } from '../../apps/host/src/main/vault.js';

function loadGuide(): MapGuide {
  const p = path.resolve(process.cwd(), 'assets/map/starter-guide.json');
  return MapGuideSchema.parse(JSON.parse(fs.readFileSync(p, 'utf8')));
}

function makeWorldFromMap(u: number, v: number, params = { a: 0.05, b: 0.006, tu: 1024, tv: 1024 }) {
  const denom = params.a * params.a + params.b * params.b;
  const du = u - params.tu;
  const dv = v - params.tv;
  return {
    x: (params.a * du + params.b * dv) / denom,
    z: (-params.b * du + params.a * dv) / denom,
  };
}

function createMemoryVault(): HostSecretVault {
  const files = new Map<string, Uint8Array>();
  const disk: VaultDiskAdapter = {
    read: (slot) => files.get(slot) ?? null,
    write: (slot, data) => {
      files.set(slot, new Uint8Array(data));
    },
    remove: (slot) => {
      files.delete(slot);
    },
  };
  return new HostSecretVault({
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s, 'utf8'),
      decryptString: (b) => Buffer.from(b).toString('utf8'),
    },
    disk,
  });
}

function buildValidPng(): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, 64, false);
  view.setUint32(20, 64, false);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

describe('Host Pairing, 5-Failure Lockout & Role Governance', () => {
  it('starts with zero fabricated game state, pairs exact username, locks after 5 failures, and prevents owner escalation', async () => {
    let nowMs = 1_700_000_000_000;
    const store = new InMemoryStateStore({ now: () => nowMs });
    const vault = createMemoryVault();
    const host = new HostController({
      vault,
      store,
      guide: loadGuide(),
      now: () => nowMs,
    });

    const initial = await host.getSnapshot();
    expect(initial.livePlayers).toEqual([]);
    expect(initial.commandReceipts).toEqual([]);
    expect(initial.calibration.verified).toBe(false);
    expect(initial.bridgeStatus).toBe('standby');
    expect(initial.bridgeBanner).toBe(HOST_STANDBY_BANNER);

    await host.connectFirebase(
      {
        apiKey: 'AIzaSyTestKeyValue123456',
        authDomain: 'lc-test.firebaseapp.com',
        databaseURL: 'https://lc-test-default-rtdb.firebaseio.com',
        projectId: 'lc-test',
        appId: '1:123:web:abc',
      },
      { mode: 'anonymous' },
    );

    const invite = await host.createInvite({ username: 'OfficerJordan', deviceType: 'tablet' });
    expect(invite.code.length).toBe(8);

    // Invites stored hashed only (never plaintext code in RTDB)
    const inviteKeys = await store.listKeys(host.getHostActor(), 'invites');
    const storedInv = await store.get(host.getHostActor(), RtdbPaths.invite(inviteKeys[0]!));
    expect(JSON.stringify(storedInv)).not.toContain(invite.code);

    // Wrong username fails
    await expect(
      host.redeemInvite(
        'client-1',
        {
          code: invite.code,
          username: 'ImposterUser',
          deviceName: 'Tablet-1',
          deviceType: 'tablet',
          devicePubNonce: 'pub_nonce_1234567890',
        },
        'uid-imposter',
      ),
    ).rejects.toMatchObject({ code: ErrorCode.E_FORBIDDEN });

    // 4 more wrong code attempts -> 5th locks invite permanently
    for (let i = 0; i < 4; i += 1) {
      nowMs += 10_000;
      await expect(
        host.redeemInvite(
          'client-2',
          {
            code: 'WRONGCODE',
            username: 'OfficerJordan',
            deviceName: 'Tablet-1',
            deviceType: 'tablet',
            devicePubNonce: 'pub_nonce_1234567890',
          },
          'uid-jordan',
        ),
      ).rejects.toThrow(ProtocolError);
    }

    // Even valid code is now locked!
    nowMs += 10_000;
    await expect(
      host.redeemInvite(
        'client-3',
        {
          code: invite.code,
          username: 'OfficerJordan',
          deviceName: 'Tablet-1',
          deviceType: 'tablet',
          devicePubNonce: 'pub_nonce_1234567890',
        },
        'uid-jordan',
      ),
    ).rejects.toMatchObject({ code: ErrorCode.E_INVITE_LOCKED });

    // Issue fresh invite and redeem cleanly
    const fresh = await host.createInvite({ username: 'OfficerJordan', deviceType: 'tablet' });
    const paired = await host.redeemInvite(
      'client-4',
      {
        code: fresh.code,
        username: 'OfficerJordan',
        deviceName: 'MDT-1',
        deviceType: 'tablet',
        devicePubNonce: 'pub_nonce_1234567890',
      },
      'uid-jordan',
    );
    expect(paired.username).toBe('OfficerJordan');
    expect(paired.isHost).toBe(false);

    // Single-use: second redeem fails
    await expect(
      host.redeemInvite(
        'client-5',
        {
          code: fresh.code,
          username: 'OfficerJordan',
          deviceName: 'MDT-2',
          deviceType: 'tablet',
          devicePubNonce: 'pub_nonce_1234567890',
        },
        'uid-jordan-2',
      ),
    ).rejects.toThrow(ProtocolError);

    // Role override works for police/fire_ems/civilian, never owner_host
    const updated = await host.setUserRoleOverride('uid-jordan', 'police');
    expect(updated.role).toBe('police');
    await expect(
      host.setUserRoleOverride('uid-jordan', 'owner_host' as unknown as 'police'),
    ).rejects.toThrow();
  });
});

describe('Host-Optional Runtime (Standby Continuity) & Client Relay Sweep', () => {
  it('continues DMs, 911, MDT, Wallet transfers, and expired relay cleanup while Host is closed (standby)', async () => {
    let nowMs = 2_000_000;
    const store = new InMemoryStateStore({ now: () => nowMs });
    const host = new HostController({
      vault: createMemoryVault(),
      store,
      guide: loadGuide(),
      now: () => nowMs,
    });

    await host.connectFirebase(
      {
        apiKey: 'AIzaSyTestKeyValue123456',
        authDomain: 'lc-test.firebaseapp.com',
        databaseURL: 'https://lc-test-default-rtdb.firebaseio.com',
        projectId: 'lc-test',
        appId: '1:123:web:abc',
      },
      { mode: 'anonymous' },
    );

    const invCiv = await host.createInvite({ username: 'CivSam' });
    const invLeo = await host.createInvite({ username: 'DeputyMaya' });
    await host.redeemInvite(
      'c1',
      {
        code: invCiv.code,
        username: 'CivSam',
        deviceName: 'Phone',
        deviceType: 'phone',
        devicePubNonce: 'nonce_civ_1234567890',
      },
      'uid-civ',
    );
    await host.redeemInvite(
      'c2',
      {
        code: invLeo.code,
        username: 'DeputyMaya',
        deviceName: 'Tablet',
        deviceType: 'tablet',
        devicePubNonce: 'nonce_leo_1234567890',
      },
      'uid-leo',
    );
    await host.setUserRoleOverride('uid-leo', 'police');
    await host.grantWalletPoints('uid-civ', 500, 'Starter RP');

    // Host shuts down -> status flips to Standby
    await host.shutdown();

    const civActor: ActorContext = { uid: 'uid-civ', role: 'civilian', isHost: false };
    const leoActor: ActorContext = { uid: 'uid-leo', role: 'police', isHost: false };

    const hostStatus = await store.get<HostBridgeStatus>(civActor, RtdbPaths.publicHostStatus());
    expect(hostStatus?.status).toBe('standby');
    expect(hostStatus?.bannerText).toBe(HOST_STANDBY_BANNER);

    // 1. Standalone DM without Host running
    await store.set(civActor, RtdbPaths.dmThreadMembers('t-1'), {
      'uid-civ': true,
      'uid-leo': true,
    });
    await store.set(civActor, RtdbPaths.dmMessage('t-1', 'm-1'), {
      senderUid: 'uid-civ',
      body: 'Hey Maya, meet at Plaza?',
      createdAt: nowMs,
    });
    expect(await store.get(leoActor, RtdbPaths.dmMessage('t-1', 'm-1'))).toMatchObject({
      body: 'Hey Maya, meet at Plaza?',
    });

    // 2. Standalone 911: civilian creates, police reads, civilian cannot read police MDT
    await store.set(civActor, RtdbPaths.incident911('inc-100'), {
      incidentId: 'inc-100',
      reporterUid: 'uid-civ',
      targetService: 'police',
      status: 'open',
      description: 'Reckless driver near Plaza',
    });
    expect(await store.get(leoActor, RtdbPaths.incident911('inc-100'))).not.toBeNull();
    await expect(store.get(civActor, RtdbPaths.policeIncident('inc-100'))).rejects.toThrow(
      ProtocolError,
    );

    // 3. Wallet transfer succeeds without Host; civilian cannot forge Host grant
    await store.set(civActor, RtdbPaths.walletLedgerEntry('tx-p2p-1'), {
      txId: 'tx-p2p-1',
      kind: 'transfer',
      fromUid: 'uid-civ',
      toUid: 'uid-leo',
      amount: 50,
      createdAt: nowMs,
    });
    await expect(
      store.set(civActor, RtdbPaths.walletLedgerEntry('tx-fake-grant'), {
        txId: 'tx-fake-grant',
        kind: 'grant',
        fromUid: 'uid-civ',
        toUid: 'uid-civ',
        amount: 99999,
        createdAt: nowMs,
      }),
    ).rejects.toThrow(ProtocolError);

    // 4. Client-side expired /mediaRelay cleanup while Host is closed
    const relay = new EphemeralMediaRelayService({ store, now: () => nowMs });
    const civLocal = new InMemoryLocalMediaStore();
    await relay.sendPhoto(civActor, civLocal, {
      transferId: 'tx-standby-ttl',
      recipients: ['uid-leo'],
      isDirectMessage: false,
      bytes: buildValidPng(),
      ttlMs: 120_000,
    });

    nowMs += 130_000;
    const purged = await relay.purgeExpiredRelays(leoActor, ['tx-standby-ttl']);
    expect(purged).toEqual(['tx-standby-ttl']);
  });
});

describe('Host Calibration Runner, Custom App Publish & SSRF Proxy', () => {
  it('publishes calibration only after >=3 valid well-spread anchors and rejects legacy manual offsets', async () => {
    const store = new InMemoryStateStore({ now: () => 3_000_000 });
    const guide = loadGuide();

    // Seed legacy manual calibration -> must be ignored!
    const host = new HostController({
      vault: createMemoryVault(),
      store,
      guide,
      persistedCalibration: { source: 'manual', offsetX: 10, offsetZ: 20, scale: 0.05 },
      now: () => 3_000_000,
    });

    expect((await host.getSnapshot()).calibration.verified).toBe(false);

    // Mock ER:LC v2 response with 3 well-spread valid anchors + extreme coords
    const p1 = makeWorldFromMap(520, 960);
    const p2 = makeWorldFromMap(1520, 560);
    const p3 = makeWorldFromMap(1640, 1440);
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          Name: 'Calibration Server',
          CurrentPlayers: 3,
          MaxPlayers: 40,
          Players: [
            { Player: 'U1:1', Team: 'Police', Location: { LocationX: p1.x, LocationZ: p1.z, StreetName: 'Liberty Boulevard', PostalCode: '101' } },
            { Player: 'U2:2', Team: 'Sheriff', Location: { LocationX: p2.x, LocationZ: p2.z, StreetName: 'County Line Road', PostalCode: '402' } },
            { Player: 'U3:3', Team: 'Fire', Location: { LocationX: p3.x, LocationZ: p3.z, StreetName: 'Valley Parkway', PostalCode: '308' } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const hostWithFeed = new HostController({
      vault: createMemoryVault(),
      store,
      guide,
      fetchFn: mockFetch,
      now: () => 3_000_000,
    });
    await hostWithFeed.connectFirebase(
      {
        apiKey: 'AIzaSyTestKeyValue123456',
        authDomain: 'lc-test.firebaseapp.com',
        databaseURL: 'https://lc-test-default-rtdb.firebaseio.com',
        projectId: 'lc-test',
        appId: '1:123:web:abc',
      },
      { mode: 'anonymous' },
    );
    hostWithFeed.setServerKey('valid-key');
    await hostWithFeed.pollOnce();

    const snap = await hostWithFeed.getSnapshot();
    expect(snap.calibration.verified).toBe(true);
    expect(snap.calibration.anchorCount).toBe(3);
    expect(snap.calibration.calibration?.source).toBe('auto-anchor');

    // Publish and remove .lcapp.html via HostController
    await hostWithFeed.updateServerConfig({ approvedCustomAppDomains: ['api.example.com'] });
    const appHtml = `<!doctype html><html><body>
      <script type="application/json" id="lc-manifest">${JSON.stringify({
        schemaVersion: 1,
        appId: 'dispatch-calc',
        name: 'Dispatch Calc',
        version: '1.0.0',
        description: 'Quick code reference',
        permissions: ['network.approved'],
        approvedDomains: ['api.example.com'],
      })}</script>
      <p>Ready</p></body></html>`;
    const published = await hostWithFeed.publishCustomApp(appHtml);
    expect(published.appId).toBe('dispatch-calc');
    expect((await hostWithFeed.getSnapshot()).customApps.length).toBe(1);
    await hostWithFeed.removeCustomApp('dispatch-calc');
    expect((await hostWithFeed.getSnapshot()).customApps.length).toBe(0);
  });

  it('re-validates DNS and domain allowlist across redirect hops and blocks private/IPv4-mapped IPv6 SSRF', async () => {
    const approved = ['api.example.com', 'cdn.example.com'];

    // 1. Safe public IP succeeds
    const okRes = await fetchForCustomApp('https://api.example.com/status', {
      approvedDomains: approved,
      dnsLookup: async () => ['93.184.216.34'],
      fetchFn: async () => new Response('{"ok":true}', { status: 200 }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body).toBe('{"ok":true}');

    // 2. Redirect to unapproved domain blocked
    await expect(
      fetchForCustomApp('https://api.example.com/redir-evil', {
        approvedDomains: approved,
        dnsLookup: async () => ['93.184.216.34'],
        fetchFn: async () =>
          new Response(null, {
            status: 302,
            headers: { Location: 'https://evil.attacker.org/steal' },
          }),
      }),
    ).rejects.toMatchObject({ code: ErrorCode.E_SSRF_BLOCKED });

    // 3. Redirect to approved domain whose DNS resolves to ::ffff:127.0.0.1 or 169.254.169.254 blocked
    for (const privateIp of ['127.0.0.1', '10.0.0.5', '169.254.169.254', '100.64.0.1', '::ffff:127.0.0.1']) {
      await expect(
        fetchForCustomApp('https://api.example.com/redir-private', {
          approvedDomains: approved,
          dnsLookup: async (host) =>
            host === 'cdn.example.com' ? [privateIp] : ['93.184.216.34'],
          fetchFn: async () =>
            new Response(null, {
              status: 302,
              headers: { Location: 'https://cdn.example.com/internal' },
            }),
        }),
      ).rejects.toMatchObject({ code: ErrorCode.E_SSRF_BLOCKED });
    }

    // 4. Excessive redirect hops (>3) blocked
    await expect(
      fetchForCustomApp('https://api.example.com/loop', {
        approvedDomains: approved,
        dnsLookup: async () => ['93.184.216.34'],
        fetchFn: async () =>
          new Response(null, {
            status: 302,
            headers: { Location: 'https://cdn.example.com/next' },
          }),
      }),
    ).rejects.toMatchObject({ code: ErrorCode.E_SSRF_BLOCKED });
  });
});
