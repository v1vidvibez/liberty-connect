import {
  HOST_LIVE_BANNER,
  HOST_STANDBY_BANNER,
  RtdbPaths,
  type ActorContext,
  type HostBridgeStatus,
  type StateStore,
  type Unsubscribe,
} from '@liberty-connect/protocol';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword,
  type Auth,
} from 'firebase/auth';
import {
  get,
  getDatabase,
  onDisconnect,
  onValue,
  ref,
  remove,
  set,
  update,
  type Database,
} from 'firebase/database';
import { z } from 'zod';
import type { FirebaseAuthSecret } from './vault.js';

export const FirebaseConfigSchema = z.object({
  apiKey: z.string().trim().min(10).max(128),
  authDomain: z.string().trim().min(4).max(160),
  databaseURL: z
    .string()
    .trim()
    .url()
    .refine((u) => u.startsWith('https://'), 'Firebase databaseURL must use HTTPS.'),
  projectId: z.string().trim().min(2).max(128),
  appId: z.string().trim().min(4).max(160),
});
export type FirebaseConfig = z.infer<typeof FirebaseConfigSchema>;

/**
 * Standard Firebase client SDK adapter (Spark $0 plan — zero Admin private key bundled).
 */
export class FirebaseHostAdapter implements StateStore {
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private db: Database | null = null;
  private uid: string | null = null;

  async connect(config: FirebaseConfig, authSecret: FirebaseAuthSecret): Promise<{ uid: string }> {
    const validated = FirebaseConfigSchema.parse(config);
    await this.disconnect();

    const appName = `liberty-host-${Date.now()}`;
    const app = initializeApp(validated, appName);
    const auth = getAuth(app);

    const cred =
      authSecret.mode === 'email_password' && authSecret.email && authSecret.password
        ? await signInWithEmailAndPassword(auth, authSecret.email, authSecret.password)
        : await signInAnonymously(auth);

    const db = getDatabase(app);
    this.app = app;
    this.auth = auth;
    this.db = db;
    this.uid = cred.user.uid;

    // Register onDisconnect fallback so Firebase flips hostStatus to Standby when Host closes
    await onDisconnect(ref(db, RtdbPaths.publicHostStatus())).set({
      status: 'standby',
      bannerText: HOST_STANDBY_BANNER,
      lastHeartbeatAt: null,
      lastSyncAt: null,
      erlcErrorCode: null,
    });

    return { uid: cred.user.uid };
  }

  getConnectedUid(): string | null {
    return this.uid;
  }

  isConnected(): boolean {
    return this.db !== null && this.uid !== null;
  }

  async disconnect(): Promise<void> {
    if (this.app) {
      await deleteApp(this.app);
    }
    this.app = null;
    this.auth = null;
    this.db = null;
    this.uid = null;
  }

  private requireDb(): Database {
    if (!this.db) {
      throw new Error('FirebaseHostAdapter is not connected.');
    }
    return this.db;
  }

  async get<T = unknown>(_actor: ActorContext, path: string): Promise<T | null> {
    const snap = await get(ref(this.requireDb(), path));
    return snap.exists() ? (snap.val() as T) : null;
  }

  async set<T = unknown>(_actor: ActorContext, path: string, value: T): Promise<void> {
    await set(ref(this.requireDb(), path), value);
  }

  async update(
    _actor: ActorContext,
    path: string,
    patch: Record<string, unknown>,
  ): Promise<void> {
    await update(ref(this.requireDb(), path), patch);
  }

  async remove(_actor: ActorContext, path: string): Promise<void> {
    await remove(ref(this.requireDb(), path));
  }

  async listKeys(_actor: ActorContext, path: string): Promise<string[]> {
    const snap = await get(ref(this.requireDb(), path));
    if (!snap.exists()) return [];
    const val = snap.val();
    if (val === null || typeof val !== 'object' || Array.isArray(val)) return [];
    return Object.keys(val as Record<string, unknown>);
  }

  subscribe<T = unknown>(
    _actor: ActorContext,
    path: string,
    listener: (value: T | null) => void,
  ): Unsubscribe {
    return onValue(ref(this.requireDb(), path), (snap) => {
      listener(snap.exists() ? (snap.val() as T) : null);
    });
  }
}

export class HostPresenceService {
  private readonly store: StateStore;
  private readonly hostActor: ActorContext;
  private readonly now: () => number;

  constructor(options: { store: StateStore; hostActor: ActorContext; now?: () => number }) {
    this.store = options.store;
    this.hostActor = options.hostActor;
    this.now = options.now ?? (() => Date.now());
  }

  async publishLive(lastSyncAt: number | null = null, erlcErrorCode: number | null = null): Promise<void> {
    const status: HostBridgeStatus = {
      status: 'live',
      bannerText: HOST_LIVE_BANNER,
      lastHeartbeatAt: this.now(),
      lastSyncAt,
      erlcErrorCode,
    };
    await this.store.set(this.hostActor, RtdbPaths.publicHostStatus(), status);
  }

  async publishStandby(lastSyncAt: number | null = null): Promise<void> {
    const status: HostBridgeStatus = {
      status: 'standby',
      bannerText: HOST_STANDBY_BANNER,
      lastHeartbeatAt: null,
      lastSyncAt,
      erlcErrorCode: null,
    };
    await this.store.set(this.hostActor, RtdbPaths.publicHostStatus(), status);
  }
}
