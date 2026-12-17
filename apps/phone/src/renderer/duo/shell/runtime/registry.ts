import { getPhoneSnapshot, subscribePhoneSnapshot } from '../../../lc/bridgeStore.ts';
import type { PublishedCustomApp } from '@liberty-connect/protocol';
import { hydrateBook as hydrateHealthBook } from '../../fixtures/health.ts';
import { hydrateBook as hydrateHomeBook } from '../../fixtures/home.ts';
import { hydrateBook as hydrateWalletBook } from '../../fixtures/wallet.ts';
import { os } from '../../sdk/index.ts';
import { registerShellRuntimeBridge } from '../../sdk/client.ts';
import type { Photo } from '../../sdk/permissions.ts';
import type { StoredFile } from '../../sdk/protocol.ts';
import { hydrateCells } from '../../uikit/kv.ts';
import type { App } from '../../uikit/app.ts';
import { APPS, DOCK, LEFT, RIGHT } from '../apps.ts';
import { device, goHome, orientation, watchOrientation } from '../device.ts';
import { subscribeToggles, toggles } from '../springboard/toggles.ts';
import { customAppIconUrl, startCatalog } from './catalog.ts';
import { fileHost } from './files.ts';
import { micHost } from './mic.ts';
import { clearNotices, postNotice } from './notifications.ts';
import { photoService } from './photos.ts';
import { startWidgets, updateWeatherWidget } from './widgets.tsx';

let revision = 0;
const listeners = new Set<() => void>();
let boot: Promise<void> | undefined;

const sdkMic = micHost('sdk');
const sdkFiles = fileHost('sdk');

export const registryRevision = () => revision;

export const subscribeRegistry = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

function notifyRegistry() {
  revision += 1;
  for (const fn of listeners) fn();
}

function projectCustomApps(): void {
  const snap = getPhoneSnapshot();
  const desired = new Map<string, PublishedCustomApp>();
  for (const app of snap.serverCustomApps) desired.set(app.appId, app);
  for (const app of snap.localCustomApps) desired.set(app.appId, app);

  let changed = false;
  for (const list of [APPS, LEFT, RIGHT, DOCK]) {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const entry = list[i]!;
      if (entry.customApp && !desired.has(entry.customApp.appId)) {
        list.splice(i, 1);
        changed = true;
      }
    }
  }

  for (const custom of desired.values()) {
    const existing = APPS.find((entry) => entry.id === custom.appId);
    const tile: App = {
      id: custom.appId,
      name: custom.name,
      light: true,
      icon: customAppIconUrl(custom.appId, custom.name),
      customApp: custom,
      view: () => null,
    };
    if (existing) {
      if (
        existing.name !== tile.name ||
        existing.customApp?.version !== custom.version ||
        existing.customApp?.htmlSource !== custom.htmlSource
      ) {
        Object.assign(existing, tile);
        changed = true;
      }
    } else {
      APPS.push(tile);
      RIGHT.push(tile);
      changed = true;
    }
  }

  if (changed) notifyRegistry();
}

export async function refreshRegistry(): Promise<void> {
  projectCustomApps();
}

function registerBridge(): void {
  registerShellRuntimeBridge({
    open: (id, arg) => device.open(id, arg),
    home: () => goHome(),
    postNotice: (notice) => postNotice('os', 'System', notice as unknown as Record<string, unknown>),
    clearNotices: (id) => clearNotices('os', id),
    photosList: () => photoService('photos.list', {}) as Promise<Photo[]>,
    photosGet: (id) => photoService('photos.get', { id }) as Promise<Blob>,
    photosAdd: (blob) => photoService('photos.add', { blob }) as Promise<Photo>,
    setWidget: (size, snapshot) => {
      if (size === 'small' || size === 'medium') updateWeatherWidget(snapshot);
    },
    watchDevice: (type, cb) => {
      if (type === 'orientation') {
        const current = orientation();
        cb({ yaw: current.yaw, hinge: current.hinge } as never);
        return watchOrientation(() => {
          const next = orientation();
          cb({ yaw: next.yaw, hinge: next.hinge } as never);
        });
      }
      if (type === 'switches') {
        cb(toggles as never);
        return subscribeToggles(() => cb(toggles as never));
      }
      return () => {};
    },
    micStart: () => sdkMic.start(),
    micPause: async () => sdkMic.pause(),
    micResume: async () => sdkMic.resume(),
    micStop: () => sdkMic.stop(),
    micStatus: async () => sdkMic.status(),
    micOnStatus: (cb) => sdkMic.onStatus(cb),
    filesList: () => sdkFiles.list() as Promise<StoredFile[]>,
    filesGet: (name) => sdkFiles.get(name),
    filesPut: (name, blob) => sdkFiles.put(name, blob),
    filesDel: (name) => sdkFiles.del(name),
  });
}

export function bootRegistry(): Promise<void> {
  if (boot) return boot;
  boot = (async () => {
    registerBridge();
    await os.connect();
    await Promise.all([
      hydrateCells(),
      hydrateHealthBook(os.storage),
      hydrateHomeBook(os.storage),
      hydrateWalletBook(os.storage),
    ]);
    subscribePhoneSnapshot(projectCustomApps);
    projectCustomApps();
    startCatalog();
    startWidgets();
  })();
  return boot;
}
