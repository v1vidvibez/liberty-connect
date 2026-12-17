import {
  MEDIA_RELAY_CHUNK_BYTES,
  MEDIA_RELAY_DEFAULT_TTL_MS,
  MEDIA_RELAY_MAX_BYTES,
  MEDIA_RELAY_MAX_TTL_MS,
  MediaRelayPayloadSchema,
  type MediaMime,
  type MediaRelayPayload,
} from './envelope.js';
import { ErrorCode, ProtocolError } from './errors.js';
import { base64ToBytes, bytesToBase64, sha256Hex, validateMediaHeader } from './security.js';
import { RtdbPaths, type ActorContext, type StateStore } from './transport.js';

export interface LocalMediaRecord {
  mediaId: string;
  mime: MediaMime;
  width: number;
  height: number;
  byteLength: number;
  sha256: string;
  bytes: Uint8Array;
  savedAt: number;
}

export interface LocalMediaStore {
  save(record: LocalMediaRecord): Promise<void>;
  get(mediaId: string): Promise<LocalMediaRecord | null>;
}

export class InMemoryLocalMediaStore implements LocalMediaStore {
  private readonly records = new Map<string, LocalMediaRecord>();

  async save(record: LocalMediaRecord): Promise<void> {
    this.records.set(record.mediaId, {
      ...record,
      bytes: new Uint8Array(record.bytes),
    });
  }

  async get(mediaId: string): Promise<LocalMediaRecord | null> {
    const found = this.records.get(mediaId);
    if (!found) return null;
    return {
      ...found,
      bytes: new Uint8Array(found.bytes),
    };
  }
}

export interface SendRelayPhotoInput {
  transferId: string;
  recipients: readonly string[];
  isDirectMessage: boolean;
  bytes: Uint8Array;
  ttlMs?: number;
}

export type MediaDisplayState =
  | { status: 'available'; record: LocalMediaRecord }
  | { status: 'expired_not_downloaded'; message: 'Expired / Not downloaded locally' };

export class EphemeralMediaRelayService {
  private readonly store: StateStore;
  private readonly now: () => number;

  constructor(options: { store: StateStore; now?: () => number }) {
    this.store = options.store;
    this.now = options.now ?? (() => Date.now());
  }

  async sendPhoto(
    actor: ActorContext,
    localStore: LocalMediaStore,
    input: SendRelayPhotoInput,
  ): Promise<{ transferId: string; mediaId: string; sha256: string; chunkCount: number }> {
    if (input.recipients.length === 0) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'At least one recipient is required.');
    }
    const ttlMs = Math.min(
      Math.max(10_000, input.ttlMs ?? MEDIA_RELAY_DEFAULT_TTL_MS),
      MEDIA_RELAY_MAX_TTL_MS,
    );

    const validated = validateMediaHeader(input.bytes, { maxBytes: MEDIA_RELAY_MAX_BYTES });
    const createdAt = this.now();
    const expiresAt = createdAt + ttlMs;
    const mediaId = input.transferId;

    // Sender always persists permanently to local PC storage first
    await localStore.save({
      mediaId,
      mime: validated.mime,
      width: validated.width,
      height: validated.height,
      byteLength: validated.byteLength,
      sha256: validated.sha256,
      bytes: input.bytes,
      savedAt: createdAt,
    });

    const chunks: Record<string, string> = {};
    let chunkIndex = 0;
    for (let offset = 0; offset < input.bytes.byteLength; offset += MEDIA_RELAY_CHUNK_BYTES) {
      const slice = input.bytes.subarray(
        offset,
        Math.min(offset + MEDIA_RELAY_CHUNK_BYTES, input.bytes.byteLength),
      );
      chunks[String(chunkIndex)] = bytesToBase64(slice);
      chunkIndex += 1;
    }

    const recipientMap: Record<string, true> = {};
    for (const r of input.recipients) {
      recipientMap[r] = true;
    }

    const payload: MediaRelayPayload = {
      meta: {
        transferId: input.transferId,
        senderUid: actor.uid,
        recipients: recipientMap,
        isDirectMessage: input.isDirectMessage,
        mime: validated.mime,
        sha256: validated.sha256,
        byteLength: validated.byteLength,
        width: validated.width,
        height: validated.height,
        chunkCount: chunkIndex,
        createdAt,
        expiresAt,
      },
      chunks,
      acks: {},
    };

    await this.store.set(actor, RtdbPaths.mediaRelay(input.transferId), payload);
    return {
      transferId: input.transferId,
      mediaId,
      sha256: validated.sha256,
      chunkCount: chunkIndex,
    };
  }

  async receivePhoto(
    actor: ActorContext,
    localStore: LocalMediaStore,
    transferId: string,
  ): Promise<LocalMediaRecord> {
    const raw = await this.store.get<unknown>(actor, RtdbPaths.mediaRelay(transferId));
    if (!raw) {
      throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Media relay payload missing or already purged.');
    }

    const parsed = MediaRelayPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ProtocolError(ErrorCode.E_MEDIA_INVALID, 'Malformed media relay payload.');
    }
    const relay = parsed.data;
    const current = this.now();

    if (relay.meta.expiresAt <= current) {
      throw new ProtocolError(ErrorCode.E_EXPIRED, 'Media relay payload expired before download.');
    }

    // Reassemble chunks in order
    const parts: Uint8Array[] = [];
    let totalLen = 0;
    for (let i = 0; i < relay.meta.chunkCount; i += 1) {
      const b64 = relay.chunks[String(i)];
      if (!b64) {
        throw new ProtocolError(ErrorCode.E_MEDIA_INVALID, `Missing media relay chunk ${i}.`);
      }
      const chunkBytes = base64ToBytes(b64);
      parts.push(chunkBytes);
      totalLen += chunkBytes.byteLength;
    }

    if (totalLen !== relay.meta.byteLength) {
      throw new ProtocolError(
        ErrorCode.E_MEDIA_INVALID,
        `Reassembled byte length ${totalLen} does not match metadata ${relay.meta.byteLength}.`,
      );
    }

    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (const part of parts) {
      combined.set(part, offset);
      offset += part.byteLength;
    }

    const computedSha = sha256Hex(combined);
    if (computedSha !== relay.meta.sha256) {
      throw new ProtocolError(ErrorCode.E_MEDIA_INVALID, 'SHA-256 verification failed for media relay.');
    }

    const headerCheck = validateMediaHeader(combined, { maxBytes: MEDIA_RELAY_MAX_BYTES });
    if (
      headerCheck.mime !== relay.meta.mime ||
      headerCheck.width !== relay.meta.width ||
      headerCheck.height !== relay.meta.height
    ) {
      throw new ProtocolError(
        ErrorCode.E_MEDIA_INVALID,
        'Media binary header does not match declared metadata.',
      );
    }

    const record: LocalMediaRecord = {
      mediaId: relay.meta.transferId,
      mime: headerCheck.mime,
      width: headerCheck.width,
      height: headerCheck.height,
      byteLength: headerCheck.byteLength,
      sha256: computedSha,
      bytes: combined,
      savedAt: current,
    };

    // Write permanently to recipient's local PC storage
    await localStore.save(record);

    // Immediate purge policy
    const recipientIds = Object.keys(relay.meta.recipients);
    if (relay.meta.isDirectMessage && recipientIds.length === 1) {
      await this.store.remove(actor, RtdbPaths.mediaRelay(transferId));
    } else {
      await this.store.set(actor, RtdbPaths.mediaRelayAck(transferId, actor.uid), current);
      const updated = await this.store.get<MediaRelayPayload>(actor, RtdbPaths.mediaRelay(transferId));
      if (updated) {
        const allAcked = Object.keys(updated.meta.recipients).every(
          (uid) => typeof updated.acks?.[uid] === 'number',
        );
        if (allAcked) {
          await this.store.remove(actor, RtdbPaths.mediaRelay(transferId));
        }
      }
    }

    return record;
  }

  async purgeExpiredRelays(actor: ActorContext, transferIds?: readonly string[]): Promise<string[]> {
    const current = this.now();
    const candidates =
      transferIds ?? (actor.isHost ? await this.store.listKeys(actor, 'mediaRelay') : []);
    const purged: string[] = [];

    for (const id of candidates) {
      const relay = await this.store.get<MediaRelayPayload>(actor, RtdbPaths.mediaRelay(id));
      if (!relay) continue;
      if (relay.meta.expiresAt <= current) {
        await this.store.remove(actor, RtdbPaths.mediaRelay(id));
        purged.push(id);
      }
    }
    return purged;
  }

  async resolveMediaDisplayState(
    localStore: LocalMediaStore,
    mediaId: string,
  ): Promise<MediaDisplayState> {
    const found = await localStore.get(mediaId);
    if (found) {
      return { status: 'available', record: found };
    }
    return {
      status: 'expired_not_downloaded',
      message: 'Expired / Not downloaded locally',
    };
  }
}
