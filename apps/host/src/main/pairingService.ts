import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  ClientAssignableRoleSchema,
  ErrorCode,
  INVITE_MAX_ATTEMPTS,
  InviteAttemptTracker,
  PairRedeemSchema,
  ProtocolError,
  RtdbPaths,
  can,
  resolveEffectiveRole,
  type ActorContext,
  type ClientAssignableRole,
  type InviteRecord,
  type PairRedeem,
  type StateStore,
} from '@liberty-connect/protocol';

const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface CreateInviteInput {
  username: string;
  deviceType?: 'phone' | 'tablet' | 'any';
  ttlMs?: number;
}

export interface IssuedInvite {
  inviteId: string;
  code: string;
  username: string;
  deviceType: 'phone' | 'tablet' | 'any';
  expiresAt: number;
}

export interface PairedDeviceRecord {
  uid: string;
  username: string;
  role: ClientAssignableRole;
  overrideRole: ClientAssignableRole | null;
  deviceName: string;
  deviceType: 'phone' | 'tablet';
  isHost: false;
  pairedAt: number;
  updatedAt: number;
}

function generateInviteCode(length = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += BASE32_ALPHABET[(bytes[i] ?? 0) % BASE32_ALPHABET.length]!;
  }
  return out;
}

export class PairingService {
  private readonly store: StateStore;
  private readonly hostActor: ActorContext;
  private readonly getHmacKey: () => string;
  private readonly now: () => number;
  private readonly attemptTracker: InviteAttemptTracker;

  constructor(options: {
    store: StateStore;
    hostActor: ActorContext;
    getHmacKey: () => string;
    now?: () => number;
  }) {
    this.store = options.store;
    this.hostActor = options.hostActor;
    this.getHmacKey = options.getHmacKey;
    this.now = options.now ?? (() => Date.now());
    this.attemptTracker = new InviteAttemptTracker({
      maxAttempts: INVITE_MAX_ATTEMPTS,
      now: this.now,
    });
  }

  hashCode(code: string): string {
    return createHmac('sha256', this.getHmacKey())
      .update(code.trim().toUpperCase())
      .digest('hex');
  }

  private constantTimeHashEquals(aHex: string, bHex: string): boolean {
    const a = Buffer.from(aHex, 'utf8');
    const b = Buffer.from(bHex, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  async createInvite(actor: ActorContext, input: CreateInviteInput): Promise<IssuedInvite> {
    if (!can(actor.role, 'host.invites.manage', { isHostLocal: actor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may create invites.');
    }

    const username = input.username.trim();
    if (username.length < 2 || username.length > 32) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Invalid Roblox username length.');
    }

    const createdAt = this.now();
    const ttlMs = Math.max(60_000, Math.min(24 * 60 * 60_000, input.ttlMs ?? 10 * 60_000));
    const expiresAt = createdAt + ttlMs;
    const code = generateInviteCode(8);
    const codeHash = this.hashCode(code);
    const inviteId = `inv-${createdAt}-${randomBytes(4).toString('hex')}`;
    const deviceType = input.deviceType ?? 'any';

    const record: InviteRecord = {
      inviteId,
      codeHash,
      username,
      deviceType,
      createdAt,
      expiresAt,
      singleUse: true,
      usedAt: null,
      failedAttempts: 0,
      maxAttempts: INVITE_MAX_ATTEMPTS,
      locked: false,
    };

    await this.store.set(this.hostActor, RtdbPaths.invite(codeHash), record);
    return { inviteId, code, username, deviceType, expiresAt };
  }

  async listInvites(): Promise<InviteRecord[]> {
    const keys = await this.store.listKeys(this.hostActor, 'invites');
    const out: InviteRecord[] = [];
    for (const k of keys) {
      const rec = await this.store.get<InviteRecord>(this.hostActor, RtdbPaths.invite(k));
      if (rec) out.push(rec);
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  async revokeInvite(actor: ActorContext, codeHash: string): Promise<void> {
    if (!can(actor.role, 'host.invites.manage', { isHostLocal: actor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may revoke invites.');
    }
    await this.store.remove(this.hostActor, RtdbPaths.invite(codeHash));
  }

  /**
   * Redeems a pairing code with brute-force rate limiting and 5-failure auto-lockout.
   */
  async redeemInvite(
    clientKey: string,
    rawPayload: PairRedeem,
    assignedUid: string,
    liveTeam: string | null = null,
  ): Promise<PairedDeviceRecord> {
    this.attemptTracker.checkClientRate(clientKey);
    const parsed = PairRedeemSchema.safeParse(rawPayload);
    if (!parsed.success) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Invalid pair.redeem payload.');
    }
    const payload = parsed.data;

    const suppliedHash = this.hashCode(payload.code);
    const directMatch = await this.store.get<InviteRecord>(
      this.hostActor,
      RtdbPaths.invite(suppliedHash),
    );

    if (!directMatch) {
      // Find active invite for that username so failed attempts lock that invite after 5 tries
      const allInvites = await this.listInvites();
      const userInvite = allInvites.find(
        (inv) => inv.username === payload.username && inv.usedAt === null,
      );
      if (userInvite) {
        if (userInvite.locked) {
          throw new ProtocolError(
            ErrorCode.E_INVITE_LOCKED,
            'Invite locked after repeated failed attempts.',
          );
        }
        const nextAttempts = userInvite.failedAttempts + 1;
        const locked = nextAttempts >= userInvite.maxAttempts;
        await this.store.set(this.hostActor, RtdbPaths.invite(userInvite.codeHash), {
          ...userInvite,
          failedAttempts: nextAttempts,
          locked,
        });
        if (locked) {
          throw new ProtocolError(
            ErrorCode.E_INVITE_LOCKED,
            'Invite invalidated after 5 failed pairing attempts.',
          );
        }
      }
      throw new ProtocolError(ErrorCode.E_AUTH, 'Invalid pairing invite code.');
    }

    if (directMatch.locked) {
      throw new ProtocolError(
        ErrorCode.E_INVITE_LOCKED,
        'Invite invalidated after repeated failed attempts.',
      );
    }

    if (!this.constantTimeHashEquals(directMatch.codeHash, suppliedHash)) {
      throw new ProtocolError(ErrorCode.E_AUTH, 'Invalid pairing invite code.');
    }

    const current = this.now();
    if (directMatch.usedAt !== null) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Pairing invite has already been used.');
    }
    if (directMatch.expiresAt <= current) {
      throw new ProtocolError(ErrorCode.E_EXPIRED, 'Pairing invite has expired.');
    }

    // Exact in-game Roblox username match required
    if (directMatch.username !== payload.username) {
      const nextAttempts = directMatch.failedAttempts + 1;
      const locked = nextAttempts >= directMatch.maxAttempts;
      await this.store.set(this.hostActor, RtdbPaths.invite(directMatch.codeHash), {
        ...directMatch,
        failedAttempts: nextAttempts,
        locked,
      });
      throw new ProtocolError(
        locked ? ErrorCode.E_INVITE_LOCKED : ErrorCode.E_FORBIDDEN,
        locked
          ? 'Invite invalidated after 5 failed attempts.'
          : 'Invite username does not match exact Roblox username.',
      );
    }

    if (directMatch.deviceType !== 'any' && directMatch.deviceType !== payload.deviceType) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        `Invite is restricted to ${directMatch.deviceType} devices.`,
      );
    }

    await this.store.set(this.hostActor, RtdbPaths.invite(directMatch.codeHash), {
      ...directMatch,
      usedAt: current,
    });

    const role = resolveEffectiveRole(liveTeam, null);
    const deviceRecord: PairedDeviceRecord = {
      uid: assignedUid,
      username: payload.username,
      role,
      overrideRole: null,
      deviceName: payload.deviceName,
      deviceType: payload.deviceType,
      isHost: false,
      pairedAt: current,
      updatedAt: current,
    };

    await this.store.set(this.hostActor, RtdbPaths.role(assignedUid), deviceRecord);
    await this.store.set(this.hostActor, RtdbPaths.publicDirectory(assignedUid), {
      uid: assignedUid,
      username: payload.username,
      role,
      deviceType: payload.deviceType,
      updatedAt: current,
    });

    return deviceRecord;
  }

  async listPairedDevices(): Promise<PairedDeviceRecord[]> {
    const keys = await this.store.listKeys(this.hostActor, 'roles');
    const out: PairedDeviceRecord[] = [];
    for (const uid of keys) {
      const rec = await this.store.get<PairedDeviceRecord & { isHost?: boolean }>(
        this.hostActor,
        RtdbPaths.role(uid),
      );
      if (rec && !rec.isHost) {
        out.push(rec);
      }
    }
    return out.sort((a, b) => b.pairedAt - a.pairedAt);
  }

  async setUserRoleOverride(
    actor: ActorContext,
    targetUid: string,
    overrideRole: ClientAssignableRole | null,
    liveTeam: string | null = null,
  ): Promise<PairedDeviceRecord> {
    if (!can(actor.role, 'host.manager', { isHostLocal: actor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may edit roles.');
    }
    if (overrideRole !== null) {
      ClientAssignableRoleSchema.parse(overrideRole);
    }

    const existing = await this.store.get<PairedDeviceRecord>(
      this.hostActor,
      RtdbPaths.role(targetUid),
    );
    if (!existing || existing.isHost) {
      throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Target paired device not found.');
    }

    const effective = resolveEffectiveRole(liveTeam, overrideRole);
    const updated: PairedDeviceRecord = {
      ...existing,
      role: effective,
      overrideRole,
      updatedAt: this.now(),
    };

    await this.store.set(this.hostActor, RtdbPaths.role(targetUid), updated);
    await this.store.set(this.hostActor, RtdbPaths.publicDirectory(targetUid), {
      uid: targetUid,
      username: updated.username,
      role: effective,
      deviceType: updated.deviceType,
      updatedAt: updated.updatedAt,
    });

    return updated;
  }

  async revokeDevice(actor: ActorContext, targetUid: string): Promise<void> {
    if (!can(actor.role, 'host.manager', { isHostLocal: actor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may revoke devices.');
    }
    await this.store.remove(this.hostActor, RtdbPaths.role(targetUid));
    await this.store.remove(this.hostActor, RtdbPaths.publicDirectory(targetUid));
  }
}
