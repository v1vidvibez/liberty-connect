import { ErrorCode, ProtocolError } from './errors.js';
import type { Role } from './roles.js';

export const RtdbPaths = {
  role: (uid: string) => `roles/${uid}`,
  publicHostStatus: () => 'public/hostStatus',
  publicTelemetry: () => 'public/telemetry',
  publicCalibration: () => 'public/calibration',
  publicConfig: () => 'public/config',
  publicCustomApps: () => 'public/customApps',
  publicLobbyMessage: (msgId: string) => `public/lobby/${msgId}`,
  publicPresence: (uid: string) => `public/presence/${uid}`,
  policeRoot: () => 'police',
  policeIncident: (incidentId: string) => `police/incidents/${incidentId}`,
  policeRecord: (recordId: string) => `police/records/${recordId}`,
  fireEmsRoot: () => 'fire_ems',
  fireEmsIncident: (incidentId: string) => `fire_ems/incidents/${incidentId}`,
  userRoot: (uid: string) => `users/${uid}`,
  userWallet: (uid: string) => `users/${uid}/wallet`,
  requestItem: (uid: string, reqId: string) => `requests/${uid}/${reqId}`,
  invite: (inviteHash: string) => `invites/${inviteHash}`,
  mediaRelay: (transferId: string) => `mediaRelay/${transferId}`,
  mediaRelayAck: (transferId: string, uid: string) => `mediaRelay/${transferId}/acks/${uid}`,
} as const;

export interface ActorContext {
  uid: string;
  role: Role;
  isHost: boolean;
}

export type Unsubscribe = () => void;

export interface StateStore {
  get<T = unknown>(actor: ActorContext, path: string): Promise<T | null>;
  set<T = unknown>(actor: ActorContext, path: string, value: T): Promise<void>;
  update(actor: ActorContext, path: string, patch: Record<string, unknown>): Promise<void>;
  remove(actor: ActorContext, path: string): Promise<void>;
  listKeys(actor: ActorContext, path: string): Promise<string[]>;
  subscribe<T = unknown>(
    actor: ActorContext,
    path: string,
    listener: (value: T | null) => void,
  ): Unsubscribe;
}

function splitPath(rawPath: string): string[] {
  const cleaned = rawPath.replace(/^\/+|\/+$/g, '');
  if (!cleaned) return [];
  const segments = cleaned.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new ProtocolError(ErrorCode.E_SCHEMA, `Invalid state path segment in "${rawPath}".`);
    }
  }
  return segments;
}

function deepClone<T>(val: T): T {
  if (val === null || val === undefined || typeof val !== 'object') {
    return val;
  }
  return structuredClone(val);
}

/**
 * Deterministic in-memory StateStore mirroring `database.rules.json` role-scoped access
 * for offline Vitest and Playwright E2E testing.
 */
export class InMemoryStateStore implements StateStore {
  private readonly root: Record<string, unknown> = {};
  private readonly listeners = new Map<string, Set<() => void>>();
  private readonly now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  private getRaw(segments: readonly string[]): unknown {
    let cur: unknown = this.root;
    for (const seg of segments) {
      if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) {
        return null;
      }
      cur = (cur as Record<string, unknown>)[seg] ?? null;
    }
    return cur ?? null;
  }

  private setRaw(segments: readonly string[], value: unknown): void {
    if (segments.length === 0) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Root writes are forbidden.');
    }
    if (value === null || value === undefined) {
      this.removeRaw(segments);
      return;
    }
    let cur: Record<string, unknown> = this.root;
    for (let i = 0; i < segments.length - 1; i += 1) {
      const seg = segments[i]!;
      const next = cur[seg];
      if (next === null || next === undefined || typeof next !== 'object' || Array.isArray(next)) {
        const created: Record<string, unknown> = {};
        cur[seg] = created;
        cur = created;
      } else {
        cur = next as Record<string, unknown>;
      }
    }
    const leaf = segments[segments.length - 1]!;
    cur[leaf] = deepClone(value);
  }

  private removeRaw(segments: readonly string[]): void {
    if (segments.length === 0) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Root delete is forbidden.');
    }
    let cur: unknown = this.root;
    for (let i = 0; i < segments.length - 1; i += 1) {
      const seg = segments[i]!;
      if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) {
        return;
      }
      cur = (cur as Record<string, unknown>)[seg];
    }
    if (cur !== null && typeof cur === 'object' && !Array.isArray(cur)) {
      delete (cur as Record<string, unknown>)[segments[segments.length - 1]!];
    }
  }

  private assertAuthorized(
    actor: ActorContext,
    segments: readonly string[],
    op: 'read' | 'write' | 'remove',
    incomingValue?: unknown,
  ): void {
    if (!actor.uid) {
      throw new ProtocolError(ErrorCode.E_AUTH, 'Authentication required.');
    }
    if (segments.length === 0) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Root read/write is denied.');
    }

    const top = segments[0]!;
    const isHost = actor.isHost && actor.role === 'owner_host';

    if (top === 'roles') {
      const targetUid = segments[1];
      if (!targetUid) {
        if (!isHost) throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Cannot enumerate roles.');
        return;
      }
      if (op === 'read') {
        if (isHost || actor.uid === targetUid) return;
        throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Cannot read another user role.');
      }
      if (!isHost) {
        throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host can modify roles.');
      }
      return;
    }

    if (top === 'public') {
      if (op === 'read') return;
      if (isHost) return;
      const sub = segments[1];
      if (sub === 'lobby' && segments.length === 3 && op === 'write') {
        const existing = this.getRaw(segments);
        const msg = incomingValue as { senderUid?: unknown; body?: unknown } | undefined;
        if (
          existing === null &&
          msg &&
          msg.senderUid === actor.uid &&
          typeof msg.body === 'string' &&
          msg.body.length <= 2000
        ) {
          return;
        }
      }
      if (sub === 'presence' && segments[2] === actor.uid) {
        return;
      }
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Host permission required for public path.');
    }

    if (top === 'police') {
      if (isHost || actor.role === 'police') return;
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Police/Sheriff role required.');
    }

    if (top === 'fire_ems') {
      if (isHost || actor.role === 'fire_ems') return;
      if (op === 'read' && actor.role === 'police') {
        const allowRead = this.getRaw(['public', 'config', 'policeCanReadFireEms']);
        if (allowRead === true) return;
      }
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Fire/EMS role required.');
    }

    if (top === 'users') {
      const targetUid = segments[1];
      if (!targetUid) {
        if (!isHost) throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Cannot list all users.');
        return;
      }
      if (op === 'read') {
        if (isHost || actor.uid === targetUid) return;
        throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Cannot read another user private data.');
      }
      if (segments[2] === 'wallet' && !isHost) {
        throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Wallet balance mutations are Host-only.');
      }
      if (isHost || actor.uid === targetUid) return;
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Cannot modify another user data.');
    }

    if (top === 'requests') {
      const targetUid = segments[1];
      if (!targetUid || (targetUid !== actor.uid && !isHost)) {
        throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Cannot access another user requests.');
      }
      if (op === 'read' || isHost) return;
      if (op === 'write' && segments.length === 3 && this.getRaw(segments) === null) {
        return;
      }
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host can update/delete requests.');
    }

    if (top === 'invites') {
      if (isHost) return;
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Invites are strictly Host-only.');
    }

    if (top === 'mediaRelay') {
      const transferId = segments[1];
      if (!transferId) {
        if (isHost) return;
        throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Cannot enumerate mediaRelay.');
      }

      const existingRelay = this.getRaw(['mediaRelay', transferId]) as
        | { meta?: { senderUid?: string; recipients?: Record<string, boolean> } }
        | null;

      if (op === 'read') {
        if (isHost) return;
        const senderUid = existingRelay?.meta?.senderUid;
        const isRecipient = existingRelay?.meta?.recipients?.[actor.uid] === true;
        if (senderUid === actor.uid || isRecipient) return;
        throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Not authorized to read this media relay.');
      }

      if (op === 'remove') {
        if (isHost) return;
        if (segments.length === 2 && existingRelay) {
          const senderUid = existingRelay.meta?.senderUid;
          const isRecipient = existingRelay.meta?.recipients?.[actor.uid] === true;
          if (senderUid === actor.uid || isRecipient) return;
        }
        throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Not authorized to delete this media relay.');
      }

      // op === 'write'
      if (isHost) return;
      if (segments.length === 2 && existingRelay === null) {
        const meta = (incomingValue as { meta?: { senderUid?: string; byteLength?: number; expiresAt?: number } })?.meta;
        if (
          meta &&
          meta.senderUid === actor.uid &&
          typeof meta.byteLength === 'number' &&
          meta.byteLength > 0 &&
          meta.byteLength <= 524_288 &&
          typeof meta.expiresAt === 'number' &&
          meta.expiresAt <= this.now() + 300_000
        ) {
          return;
        }
      }
      if (segments.length === 4 && segments[2] === 'acks' && segments[3] === actor.uid) {
        if (existingRelay?.meta?.recipients?.[actor.uid] === true) {
          return;
        }
      }
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Not authorized to write to this media relay.');
    }

    throw new ProtocolError(ErrorCode.E_FORBIDDEN, `Access denied to unknown path "${top}".`);
  }

  private notifySubscribers(changedPath: string): void {
    for (const [subPath, set] of this.listeners.entries()) {
      if (
        subPath === changedPath ||
        changedPath.startsWith(`${subPath}/`) ||
        subPath.startsWith(`${changedPath}/`)
      ) {
        for (const fn of set) {
          fn();
        }
      }
    }
  }

  async get<T = unknown>(actor: ActorContext, rawPath: string): Promise<T | null> {
    const segments = splitPath(rawPath);
    this.assertAuthorized(actor, segments, 'read');
    return deepClone(this.getRaw(segments)) as T | null;
  }

  async set<T = unknown>(actor: ActorContext, rawPath: string, value: T): Promise<void> {
    const segments = splitPath(rawPath);
    this.assertAuthorized(actor, segments, 'write', value);
    this.setRaw(segments, value);
    this.notifySubscribers(segments.join('/'));
  }

  async update(actor: ActorContext, rawPath: string, patch: Record<string, unknown>): Promise<void> {
    const baseSegments = splitPath(rawPath);
    for (const [k, v] of Object.entries(patch)) {
      const childSegments = [...baseSegments, ...splitPath(k)];
      if (v === null || v === undefined) {
        this.assertAuthorized(actor, childSegments, 'remove');
        this.removeRaw(childSegments);
      } else {
        this.assertAuthorized(actor, childSegments, 'write', v);
        this.setRaw(childSegments, v);
      }
      this.notifySubscribers(childSegments.join('/'));
    }
  }

  async remove(actor: ActorContext, rawPath: string): Promise<void> {
    const segments = splitPath(rawPath);
    this.assertAuthorized(actor, segments, 'remove');
    this.removeRaw(segments);
    this.notifySubscribers(segments.join('/'));
  }

  async listKeys(actor: ActorContext, rawPath: string): Promise<string[]> {
    const segments = splitPath(rawPath);
    this.assertAuthorized(actor, segments, 'read');
    const node = this.getRaw(segments);
    if (node === null || typeof node !== 'object' || Array.isArray(node)) {
      return [];
    }
    return Object.keys(node as Record<string, unknown>);
  }

  subscribe<T = unknown>(
    actor: ActorContext,
    rawPath: string,
    listener: (value: T | null) => void,
  ): Unsubscribe {
    const segments = splitPath(rawPath);
    this.assertAuthorized(actor, segments, 'read');
    const canonical = segments.join('/');
    let set = this.listeners.get(canonical);
    if (!set) {
      set = new Set();
      this.listeners.set(canonical, set);
    }
    const handler = () => {
      try {
        this.assertAuthorized(actor, segments, 'read');
        listener(deepClone(this.getRaw(segments)) as T | null);
      } catch {
        listener(null);
      }
    };
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) {
        this.listeners.delete(canonical);
      }
    };
  }
}
