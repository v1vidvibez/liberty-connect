import type { ActorContext, StateStore, Unsubscribe } from '@liberty-connect/protocol';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, signInAnonymously, type Auth } from 'firebase/auth';
import {
  get,
  getDatabase,
  onValue,
  ref,
  remove,
  set,
  update,
  type Database,
} from 'firebase/database';

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  appId: string;
}

export class FirebaseTabletAdapter implements StateStore {
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private db: Database | null = null;
  private uid: string | null = null;

  async connect(config: FirebaseClientConfig): Promise<{ uid: string }> {
    await this.disconnect();
    const app = initializeApp(config, `liberty-tablet-${Date.now()}`);
    const auth = getAuth(app);
    const cred = await signInAnonymously(auth);
    this.app = app;
    this.auth = auth;
    this.db = getDatabase(app);
    this.uid = cred.user.uid;
    return { uid: cred.user.uid };
  }

  isConnected(): boolean {
    return this.db !== null && this.uid !== null;
  }

  getUid(): string | null {
    return this.uid;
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
      throw new Error('FirebaseTabletAdapter is not connected.');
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
