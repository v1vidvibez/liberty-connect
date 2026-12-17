import {
  getActivePhoneApi,
  getPhoneSnapshot,
  refreshPhoneSnapshot,
  setPhoneSnapshot,
  subscribePhoneSnapshot,
} from '../../../lc/bridgeStore.ts';
import type { PublishedCustomApp } from '@liberty-connect/protocol';
import type { Store, StoreRow, StoreState } from '../../sdk/store.ts';

const PALETTE = ['#007aff', '#34c759', '#ff9500', '#af52de', '#ff2d55', '#5ac8fa', '#5856d6'];

export function customAppIconUrl(appId: string, name: string): string {
  let hash = 0;
  for (let i = 0; i < appId.length; i += 1) {
    hash = (hash * 31 + appId.charCodeAt(i)) >>> 0;
  }
  const bg = PALETTE[hash % PALETTE.length]!;
  const letter = (name.trim().slice(0, 1) || 'A').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="42" fill="${bg}"/><text x="96" y="118" text-anchor="middle" fill="#ffffff" font-family="-apple-system,BlinkMacSystemFont,sans-serif" font-size="88" font-weight="700">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const CATALOG_LABEL = 'Server Catalog';
const errors = new Map<string, string>();
const listeners = new Set<() => void>();
let state: StoreState = {
  rows: [],
  loading: false,
  source: CATALOG_LABEL,
  developer: false,
};

function buildRows(): StoreRow[] {
  const snap = getPhoneSnapshot();
  const localMap = new Map<string, PublishedCustomApp>();
  for (const app of snap.localCustomApps) localMap.set(app.appId, app);

  const combined = new Map<string, PublishedCustomApp>();
  for (const app of snap.serverCustomApps) combined.set(app.appId, app);
  for (const app of snap.localCustomApps) combined.set(app.appId, app);

  return [...combined.values()]
    .map<StoreRow>((app) => {
      const isServer = snap.serverCustomApps.some((s) => s.appId === app.appId);
      const isInstalled = localMap.has(app.appId) || isServer;
      return {
        id: app.appId,
        name: app.name,
        author: app.author,
        lane: isServer ? 'official' : 'community',
        permissions: [...app.permissions],
        version: app.version,
        installed: isInstalled ? app.version : undefined,
        recovery: false,
        compatible: true,
        preinstalled: false,
        error: errors.get(app.appId),
        icon: customAppIconUrl(app.appId, app.name),
        bytes: new TextEncoder().encode(app.htmlSource).byteLength,
        note: app.description,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function sync() {
  state = {
    ...state,
    rows: buildRows(),
    loading: false,
  };
  for (const cb of listeners) cb();
}

export const store: Store = {
  async loadCatalog(_url: string) {
    await refreshPhoneSnapshot();
    sync();
  },
  async resetCatalog() {
    await refreshPhoneSnapshot();
    sync();
  },
  subscribe(cb) {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },
  snapshot: () => state,
  async refresh() {
    await refreshPhoneSnapshot();
    sync();
  },
  async install(id: string) {
    const api = getActivePhoneApi();
    if (!api) return;
    errors.delete(id);
    try {
      const snap = getPhoneSnapshot();
      const target =
        snap.serverCustomApps.find((a) => a.appId === id) ??
        snap.localCustomApps.find((a) => a.appId === id);
      if (!target) throw new Error('App package not found in server catalog.');
      const next = await api.installCustomApp(target.htmlSource);
      setPhoneSnapshot(next);
    } catch (e) {
      errors.set(id, e instanceof Error ? e.message : String(e));
    } finally {
      sync();
    }
  },
  async remove(id: string) {
    const api = getActivePhoneApi();
    if (!api) return;
    errors.delete(id);
    try {
      const next = await api.removeCustomApp(id);
      setPhoneSnapshot(next);
    } catch (e) {
      errors.set(id, e instanceof Error ? e.message : String(e));
    } finally {
      sync();
    }
  },
  async retry(_id: string) {
    await store.refresh();
  },
  async restore(_id: string) {
    await store.refresh();
  },
};

let started = false;
export function startCatalog() {
  if (started) return;
  started = true;
  subscribePhoneSnapshot(sync);
  sync();
}
