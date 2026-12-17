import { describe, expect, it } from 'vitest';
import {
  EphemeralMediaRelayService,
  ErrorCode,
  InMemoryLocalMediaStore,
  InMemoryStateStore,
  MEDIA_RELAY_CHUNK_BYTES,
  ProtocolError,
  RtdbPaths,
  type ActorContext,
} from '@liberty-connect/protocol';

function createValidPng(width = 32, height = 32, extraPaddingBytes = 0): Uint8Array {
  const len = Math.max(32, 32 + extraPaddingBytes);
  const bytes = new Uint8Array(len);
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

describe('Ephemeral Media Relay & Local-First Photo Storage', () => {
  it('chunks <= 64 KB, verifies magic bytes + SHA-256 on recipient, saves locally, and immediately purges 1-to-1 DM relay', async () => {
    const nowMs = 1_000_000;
    const store = new InMemoryStateStore({ now: () => nowMs });
    const relay = new EphemeralMediaRelayService({ store, now: () => nowMs });

    const host: ActorContext = { uid: 'host', role: 'owner_host', isHost: true };
    const sender: ActorContext = { uid: 'user-a', role: 'civilian', isHost: false };
    const recipient: ActorContext = { uid: 'user-b', role: 'police', isHost: false };
    const senderLocal = new InMemoryLocalMediaStore();
    const recipientLocal = new InMemoryLocalMediaStore();

    // 100 KB PNG -> forces 2 chunks <= 64 KB each
    const pngBytes = createValidPng(256, 256, 100 * 1024);
    expect(pngBytes.byteLength).toBeGreaterThan(MEDIA_RELAY_CHUNK_BYTES);

    const sent = await relay.sendPhoto(sender, senderLocal, {
      transferId: 'tx-dm-1',
      recipients: [recipient.uid],
      isDirectMessage: true,
      bytes: pngBytes,
    });

    expect(sent.chunkCount).toBe(2);
    expect(await senderLocal.get('tx-dm-1')).not.toBeNull();
    expect(await store.get(host, RtdbPaths.mediaRelay('tx-dm-1'))).not.toBeNull();

    const saved = await relay.receivePhoto(recipient, recipientLocal, 'tx-dm-1');
    expect(saved.sha256).toBe(sent.sha256);
    expect(saved.width).toBe(256);
    expect(saved.height).toBe(256);
    expect(await recipientLocal.get('tx-dm-1')).not.toBeNull();

    // Immediately purged from Firebase RTDB after 1-to-1 local save
    expect(await store.get(host, RtdbPaths.mediaRelay('tx-dm-1'))).toBeNull();
  });

  it('blocks unauthorized third-party users from reading another user relay payload', async () => {
    const store = new InMemoryStateStore({ now: () => 500_000 });
    const relay = new EphemeralMediaRelayService({ store, now: () => 500_000 });

    const sender: ActorContext = { uid: 'user-a', role: 'civilian', isHost: false };
    const attacker: ActorContext = { uid: 'user-c', role: 'civilian', isHost: false };
    const senderLocal = new InMemoryLocalMediaStore();
    const attackerLocal = new InMemoryLocalMediaStore();

    await relay.sendPhoto(sender, senderLocal, {
      transferId: 'tx-secret-1',
      recipients: ['user-b'],
      isDirectMessage: true,
      bytes: createValidPng(64, 64),
    });

    await expect(relay.receivePhoto(attacker, attackerLocal, 'tx-secret-1')).rejects.toThrow(
      ProtocolError,
    );
    await expect(store.get(attacker, RtdbPaths.mediaRelay('tx-secret-1'))).rejects.toThrow(
      ProtocolError,
    );
  });

  it('purges multi-recipient relays when all recipients ACK, or on TTL expiry with expired fallback state', async () => {
    let nowMs = 2_000_000;
    const store = new InMemoryStateStore({ now: () => nowMs });
    const relay = new EphemeralMediaRelayService({ store, now: () => nowMs });

    const host: ActorContext = { uid: 'host', role: 'owner_host', isHost: true };
    const sender: ActorContext = { uid: 'user-a', role: 'civilian', isHost: false };
    const r1: ActorContext = { uid: 'user-b', role: 'police', isHost: false };
    const r2: ActorContext = { uid: 'user-c', role: 'police', isHost: false };

    const senderLocal = new InMemoryLocalMediaStore();
    const r1Local = new InMemoryLocalMediaStore();
    const r2Local = new InMemoryLocalMediaStore();

    await relay.sendPhoto(sender, senderLocal, {
      transferId: 'tx-group-1',
      recipients: [r1.uid, r2.uid],
      isDirectMessage: false,
      bytes: createValidPng(48, 48),
      ttlMs: 120_000,
    });

    await relay.receivePhoto(r1, r1Local, 'tx-group-1');
    // Still present because r2 hasn't ACKed yet
    expect(await store.get(host, RtdbPaths.mediaRelay('tx-group-1'))).not.toBeNull();

    await relay.receivePhoto(r2, r2Local, 'tx-group-1');
    // Purged once all active recipients ACKed
    expect(await store.get(host, RtdbPaths.mediaRelay('tx-group-1'))).toBeNull();

    // Now test TTL expiry when r2 is offline
    await relay.sendPhoto(sender, senderLocal, {
      transferId: 'tx-group-ttl',
      recipients: [r1.uid, r2.uid],
      isDirectMessage: false,
      bytes: createValidPng(48, 48),
      ttlMs: 120_000,
    });
    await relay.receivePhoto(r1, r1Local, 'tx-group-ttl');

    nowMs += 125_000;
    const purged = await relay.purgeExpiredRelays(host);
    expect(purged).toContain('tx-group-ttl');
    expect(await store.get(host, RtdbPaths.mediaRelay('tx-group-ttl'))).toBeNull();

    const r2State = await relay.resolveMediaDisplayState(r2Local, 'tx-group-ttl');
    expect(r2State).toEqual({
      status: 'expired_not_downloaded',
      message: 'Expired / Not downloaded locally',
    });
  });

  it('rejects tampered relay chunks with SHA-256 mismatch and does not save locally', async () => {
    const store = new InMemoryStateStore({ now: () => 100_000 });
    const relay = new EphemeralMediaRelayService({ store, now: () => 100_000 });

    const host: ActorContext = { uid: 'host', role: 'owner_host', isHost: true };
    const sender: ActorContext = { uid: 'user-a', role: 'civilian', isHost: false };
    const recipient: ActorContext = { uid: 'user-b', role: 'police', isHost: false };
    const senderLocal = new InMemoryLocalMediaStore();
    const recipientLocal = new InMemoryLocalMediaStore();

    await relay.sendPhoto(sender, senderLocal, {
      transferId: 'tx-tamper',
      recipients: [recipient.uid],
      isDirectMessage: true,
      bytes: createValidPng(64, 64),
    });

    // Tamper chunk 0 bytes directly in store
    await store.set(host, `${RtdbPaths.mediaRelay('tx-tamper')}/chunks/0`, btoa('tampered-bytes-not-a-png'));

    await expect(relay.receivePhoto(recipient, recipientLocal, 'tx-tamper')).rejects.toMatchObject({
      code: ErrorCode.E_MEDIA_INVALID,
    });
    expect(await recipientLocal.get('tx-tamper')).toBeNull();
  });
});
