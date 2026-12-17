import { PlatformError } from './guards.ts';
import type { Photo } from './permissions.ts';
import {
  type Change,
  type DeviceEvent,
  type DeviceEvents,
  type Entry,
  type Expect,
  type KV,
  LIMITS,
  type MicResult,
  type MicStatus,
  type Notice,
  type Snapshot,
  type StoredFile,
  type ViewInfo,
  type WidgetSnapshot,
} from './protocol.ts';

type Command = { type: string; payload: string };
type Listener = (e: unknown) => void;

export interface ShellRuntimeBridge {
  open: (id: string, arg?: string) => void;
  home: () => void;
  postNotice: (notice: Notice) => { id: string };
  clearNotices: (id?: string) => void;
  photosList: () => Promise<Photo[]>;
  photosGet: (id: string) => Promise<Blob>;
  photosAdd: (blob: Blob) => Promise<Photo>;
  setWidget: (size: 'small' | 'medium', snapshot: WidgetSnapshot) => void;
  watchDevice: <K extends DeviceEvent>(
    type: K,
    cb: (data: DeviceEvents[K]) => void,
  ) => () => void;
  micStart: () => Promise<void>;
  micPause: () => Promise<void>;
  micResume: () => Promise<void>;
  micStop: () => Promise<MicResult | null>;
  micStatus: () => Promise<MicStatus>;
  micOnStatus: (cb: (s: MicStatus) => void) => () => void;
  filesList: () => Promise<StoredFile[]>;
  filesGet: (name: string) => Promise<Blob | null>;
  filesPut: (name: string, blob: Blob) => Promise<StoredFile>;
  filesDel: (name: string) => Promise<void>;
}

let shellBridge: ShellRuntimeBridge | null = null;
let currentView: ViewInfo = {
  display: 'inner',
  placement: 'full',
  width: 768,
  height: 540,
  visible: true,
  active: true,
  focused: true,
  angle: 180,
};
const viewListeners = new Set<(v: ViewInfo) => void>();

export function registerShellRuntimeBridge(bridge: ShellRuntimeBridge): void {
  shellBridge = bridge;
}

export function updateSdkView(next: Partial<ViewInfo>): void {
  const updated = { ...currentView, ...next };
  if (
    updated.display === currentView.display &&
    updated.placement === currentView.placement &&
    updated.width === currentView.width &&
    updated.height === currentView.height &&
    updated.visible === currentView.visible &&
    updated.active === currentView.active &&
    updated.focused === currentView.focused &&
    Math.abs(updated.angle - currentView.angle) < 0.2
  ) {
    return;
  }
  currentView = updated;
  for (const cb of viewListeners) cb(currentView);
}

class LocalKVStore implements KV {
  private readonly prefix: string | null;
  private readonly map = new Map<string, string>();
  private readonly watchers = new Set<(c: Change) => void>();
  private readonly log: Change[] = [];
  private rev = 0;
  private readonly gen = 1;

  constructor(storagePrefix: string | null) {
    this.prefix = storagePrefix;
    if (this.prefix && typeof localStorage !== 'undefined') {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const full = localStorage.key(i);
          if (full && full.startsWith(this.prefix)) {
            const val = localStorage.getItem(full);
            if (val !== null) {
              this.map.set(full.slice(this.prefix.length), val);
            }
          }
        }
      } catch {
        // Ignore storage read errors
      }
    }
  }

  private checkExpect(expect?: Expect): void {
    if (!expect) return;
    if (expect.gen !== this.gen) throw new PlatformError('E_GONE');
    if (expect.rev !== this.rev) throw new PlatformError('E_CONFLICT');
  }

  private record(k: string, v: string | null): number {
    this.rev += 1;
    const change: Change = { rev: this.rev, k, v };
    this.log.push(change);
    if (this.log.length > 512) this.log.shift();
    for (const cb of this.watchers) cb(change);
    return this.rev;
  }

  async get(k: string): Promise<string | null> {
    return this.map.get(k) ?? null;
  }

  async entry(k: string): Promise<Entry> {
    return { k, v: this.map.get(k) ?? null, rev: this.rev, gen: this.gen };
  }

  async set(k: string, v: string, expect?: Expect): Promise<{ rev: number }> {
    this.checkExpect(expect);
    this.map.set(k, v);
    if (this.prefix && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(`${this.prefix}${k}`, v);
      } catch {
        // Ignore quota errors
      }
    }
    return { rev: this.record(k, v) };
  }

  async del(k: string, expect?: Expect): Promise<{ rev: number }> {
    this.checkExpect(expect);
    this.map.delete(k);
    if (this.prefix && typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(`${this.prefix}${k}`);
      } catch {
        // Ignore errors
      }
    }
    return { rev: this.record(k, null) };
  }

  async keys(cursor?: string): Promise<{ keys: string[]; cursor?: string }> {
    const all = [...this.map.keys()].sort();
    const start = cursor ? Number(cursor) || 0 : 0;
    const slice = all.slice(start, start + LIMITS.page);
    const nextCursor = start + slice.length < all.length ? String(start + slice.length) : undefined;
    return nextCursor !== undefined ? { keys: slice, cursor: nextCursor } : { keys: slice };
  }

  async snapshot(cursor?: string): Promise<Snapshot> {
    const all = [...this.map.entries()].sort(([a], [b]) => a.localeCompare(b));
    const start = cursor ? Number(cursor) || 0 : 0;
    const slice = all.slice(start, start + LIMITS.page);
    const nextCursor = start + slice.length < all.length ? String(start + slice.length) : undefined;
    return nextCursor !== undefined
      ? { rev: this.rev, entries: slice, cursor: nextCursor }
      : { rev: this.rev, entries: slice };
  }

  watch(since: number, cb: (e: Change) => void): () => void {
    this.watchers.add(cb);
    if (since < this.rev) {
      for (const item of this.log) {
        if (item.rev > since) cb(item);
      }
    }
    return () => {
      this.watchers.delete(cb);
    };
  }
}

export function createClient() {
  const sessionKv = new LocalKVStore(null);
  const storageKv = new LocalKVStore('lc.duo.s.');
  const owners = new Set<(o: { epoch: number } | null) => void>();
  const args = new Set<(arg: string) => void>();
  const sides = new Set<() => void>();
  const commands = new Set<(c: Command) => Promise<void> | void>();

  const client = {
    connect(): Promise<void> {
      return Promise.resolve();
    },
    ready() {
      // No-op in-process
    },
    get view(): ViewInfo {
      return currentView;
    },
    set view(v: ViewInfo) {
      currentView = v;
    },
    onView(cb: (v: ViewInfo) => void) {
      viewListeners.add(cb);
      return () => {
        viewListeners.delete(cb);
      };
    },
    owner: { epoch: 1 } as { epoch: number } | null,
    onOwner(cb: (o: { epoch: number } | null) => void) {
      owners.add(cb);
      return () => {
        owners.delete(cb);
      };
    },
    session: Object.assign(sessionKv, {
      arg: undefined as string | undefined,
      migration: undefined as { from: string } | undefined,
      onArg(cb: (arg: string) => void) {
        args.add(cb);
        return () => {
          args.delete(cb);
        };
      },
    }),
    storage: Object.assign(storageKv, { limits: LIMITS }),
    commands: {
      async send(_type: string, _payload: string) {
        // No-op
      },
      onCommand(cb: (c: Command) => Promise<void> | void) {
        commands.add(cb);
        return () => {
          commands.delete(cb);
        };
      },
    },
    widget: {
      async set(size: 'small' | 'medium', snapshot: WidgetSnapshot) {
        shellBridge?.setWidget(size, snapshot);
      },
    },
    async open(id: string, arg?: string) {
      shellBridge?.open(id, arg);
    },
    async home() {
      shellBridge?.home();
    },
    notify: {
      async post(notice: Notice) {
        return shellBridge ? shellBridge.postNotice(notice) : { id: crypto.randomUUID() };
      },
      async clear(id?: string) {
        shellBridge?.clearNotices(id);
      },
    },
    sideButton: {
      async claim() {},
      async release() {},
      onDouble(cb: () => void) {
        sides.add(cb);
        return () => {
          sides.delete(cb);
        };
      },
    },
    device: {
      on<K extends DeviceEvent>(type: K, cb: (e: DeviceEvents[K]) => void): () => void {
        if (!shellBridge) return () => {};
        return shellBridge.watchDevice(type, cb as Listener as (data: DeviceEvents[K]) => void);
      },
    },
    photos: {
      list: () => (shellBridge ? shellBridge.photosList() : Promise.resolve([])),
      get: (id: string) =>
        shellBridge
          ? shellBridge.photosGet(id)
          : Promise.reject(new PlatformError('E_UNSUPPORTED')),
      add: (blob: Blob) =>
        shellBridge
          ? shellBridge.photosAdd(blob)
          : Promise.reject(new PlatformError('E_UNSUPPORTED')),
    },
    mic: {
      start: () => (shellBridge ? shellBridge.micStart() : Promise.resolve()),
      pause: () => (shellBridge ? shellBridge.micPause() : Promise.resolve()),
      resume: () => (shellBridge ? shellBridge.micResume() : Promise.resolve()),
      stop: () => (shellBridge ? shellBridge.micStop() : Promise.resolve(null)),
      status: () =>
        shellBridge
          ? shellBridge.micStatus()
          : Promise.resolve({ state: 'idle', elapsed: 0, level: 0 } as MicStatus),
      onStatus: (cb: (s: MicStatus) => void) =>
        shellBridge ? shellBridge.micOnStatus(cb) : () => {},
    },
    files: {
      list: () => (shellBridge ? shellBridge.filesList() : Promise.resolve([])),
      get: (name: string) => (shellBridge ? shellBridge.filesGet(name) : Promise.resolve(null)),
      put: (name: string, blob: Blob) =>
        shellBridge
          ? shellBridge.filesPut(name, blob)
          : Promise.reject(new PlatformError('E_UNSUPPORTED')),
      del: (name: string) => (shellBridge ? shellBridge.filesDel(name) : Promise.resolve()),
    },
  };

  return client;
}
