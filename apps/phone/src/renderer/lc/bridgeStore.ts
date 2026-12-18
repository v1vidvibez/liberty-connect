import { useSyncExternalStore } from 'react';
import { HOST_STANDBY_BANNER } from '@liberty-connect/protocol';
import {
  getPhoneBridge,
  type PhoneBridgeApi,
  type PhoneSnapshotView,
} from '../types.ts';

export const EMPTY_SNAPSHOT: PhoneSnapshotView = {
  onboardingCompleted: true,
  username: 'LocalPlayer',
  role: 'civilian',
  hasPin: false,
  pinLength: null,
  unlocked: true,
  preferences: {
    theme: 'dark',
    textScale: 'default',
    wallpaperId: 'aurora-slate',
    focusMode: false,
    silentMode: false,
    shortcuts: {
      home: 'Alt+H',
      lock: 'Alt+L',
      notifications: 'Alt+N',
      maps: 'Alt+M',
      emergency911: 'Alt+9',
    },
  },
  homeLayout: {
    appOrder: [],
    dock: [],
    folders: [],
  },
  mutedThreads: [],
  contacts: [],
  notes: [],
  calendarEvents: [],
  reminders: [],
  notifications: [],
  localCustomApps: [],
  customAppStorage: {},
  threads: { lobby: [] },
  calls: [],
  incidents911: [],
  walletLedger: [],
  walletBalance: 0,
  vaultStatus: {
    encryptionAvailable: false,
    persistenceMode: 'memory_only',
    hasPairingCredentials: false,
  },
  firebaseConnected: false,
  hostStatus: {
    status: 'standby',
    bannerText: HOST_STANDBY_BANNER,
    lastHeartbeatAt: null,
    lastSyncAt: null,
    erlcErrorCode: null,
  },
  calibration: {
    verified: false,
    anchorCount: 0,
    lastReason: 'Unverified — live markers and live routing hidden until >= 3 anchors verify.',
  },
  livePlayers: [],
  media: [],
  serverCustomApps: [],
  captureConsentGranted: false,
  softwareUpdate: {
    installedVersion: 'iOS 27',
    installedBuild: '27A100',
    installedReleaseId: '27.0.0',
    activeOtaDir: null,
    lastCheckedAt: null,
    updateAvailable: false,
    availableUpdate: null,
    history: [],
  },
};

let currentSnapshot: PhoneSnapshotView = EMPTY_SNAPSHOT;
const listeners = new Set<() => void>();
let pollTimer: number | null = null;

function emit() {
  for (const fn of listeners) fn();
}

export function getPhoneSnapshot(): PhoneSnapshotView {
  return currentSnapshot;
}

export function setPhoneSnapshot(next: PhoneSnapshotView): void {
  currentSnapshot = next;
  emit();
}

export function subscribePhoneSnapshot(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function usePhoneSnapshot(): PhoneSnapshotView {
  return useSyncExternalStore(subscribePhoneSnapshot, getPhoneSnapshot, getPhoneSnapshot);
}

export function getActivePhoneApi(): PhoneBridgeApi | undefined {
  return getPhoneBridge()?.phone;
}

export async function refreshPhoneSnapshot(): Promise<PhoneSnapshotView> {
  const api = getActivePhoneApi();
  if (!api) return currentSnapshot;
  const next = await api.getSnapshot();
  setPhoneSnapshot(next);
  return next;
}

export async function runPhoneAction(
  fn: (api: PhoneBridgeApi) => Promise<PhoneSnapshotView>,
): Promise<PhoneSnapshotView> {
  const api = getActivePhoneApi();
  if (!api) return currentSnapshot;
  const next = await fn(api);
  setPhoneSnapshot(next);
  return next;
}

export async function initLcBridge(): Promise<PhoneSnapshotView | null> {
  const api = getActivePhoneApi();
  if (!api) return null;
  const snap = await api.getSnapshot();
  setPhoneSnapshot(snap);

  if (pollTimer === null) {
    pollTimer = window.setInterval(() => {
      if (currentSnapshot.vaultStatus.hasPairingCredentials || currentSnapshot.firebaseConnected) {
        void refreshPhoneSnapshot().catch(() => {});
      }
    }, 3000);
  }
  return snap;
}
