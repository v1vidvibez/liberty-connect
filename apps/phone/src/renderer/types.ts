import type { LcIconName, LcTextScale, LcThemeMode } from '@liberty-connect/ui-kit';
import type {
  CallState,
  ClientAssignableRole,
  EmergencyServiceTarget,
  HostBridgeStatus,
  PlayerTelemetryDto,
  PublishedCustomApp,
  SoftwareUpdateRelease,
  WalletLedgerEntry,
} from '@liberty-connect/protocol';

export type PhoneAppId =
  | 'messages'
  | 'calls'
  | 'emergency911'
  | 'camera'
  | 'photos'
  | 'maps'
  | 'contacts'
  | 'notes'
  | 'calendar'
  | 'reminders'
  | 'calculator'
  | 'wallet'
  | 'store'
  | 'settings'
  | 'connection'
  | 'notifications'
  | 'backup'
  | 'about';

export const PHONE_APPS_META: Record<PhoneAppId, { id: PhoneAppId; title: string; icon: LcIconName }> = {
  messages: { id: 'messages', title: 'Messages', icon: 'messages' },
  calls: { id: 'calls', title: 'Calls', icon: 'calls' },
  emergency911: { id: 'emergency911', title: 'Private 911', icon: 'emergency911' },
  camera: { id: 'camera', title: 'Camera', icon: 'camera' },
  photos: { id: 'photos', title: 'Photos', icon: 'photos' },
  maps: { id: 'maps', title: 'Maps', icon: 'maps' },
  contacts: { id: 'contacts', title: 'Contacts', icon: 'contacts' },
  notes: { id: 'notes', title: 'Notes', icon: 'notes' },
  calendar: { id: 'calendar', title: 'Calendar', icon: 'calendar' },
  reminders: { id: 'reminders', title: 'Reminders', icon: 'reminders' },
  calculator: { id: 'calculator', title: 'Calculator', icon: 'calculator' },
  wallet: { id: 'wallet', title: 'Wallet', icon: 'wallet' },
  store: { id: 'store', title: 'App Store', icon: 'store' },
  settings: { id: 'settings', title: 'Settings', icon: 'settings' },
  connection: { id: 'connection', title: 'Connection', icon: 'connection' },
  notifications: { id: 'notifications', title: 'Alerts', icon: 'notifications' },
  backup: { id: 'backup', title: 'Backup', icon: 'backup' },
  about: { id: 'about', title: 'About', icon: 'about' },
};

export interface LocalMediaItemView {
  mediaId: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
  byteLength: number;
  sha256: string;
  savedAt: number;
  label: string;
  favorite: boolean;
  rotationDeg: 0 | 90 | 180 | 270;
  cropBox: { xPct: number; yPct: number; wPct: number; hPct: number } | null;
  trashedAt: number | null;
  dataUrl: string;
}

export interface PhoneSnapshotView {
  onboardingCompleted: boolean;
  username: string;
  role: ClientAssignableRole;
  hasPin: boolean;
  pinLength: number | null;
  unlocked: boolean;
  preferences: {
    theme: LcThemeMode;
    textScale: LcTextScale;
    wallpaperId: string;
    focusMode: boolean;
    silentMode: boolean;
    shortcuts: {
      home: string;
      lock: string;
      notifications: string;
      maps: string;
      emergency911: string;
    };
  };
  homeLayout: {
    appOrder: string[];
    dock: string[];
    folders: Array<{ folderId: string; name: string; appIds: string[] }>;
  };
  mutedThreads: string[];
  contacts: Array<{
    id: string;
    name: string;
    username: string;
    roleLabel: string;
    phoneTag: string;
    notes: string;
  }>;
  notes: Array<{ id: string; title: string; body: string; updatedAt: number }>;
  calendarEvents: Array<{ id: string; title: string; dateIso: string; notes: string }>;
  reminders: Array<{ id: string; title: string; dueAt: number; completed: boolean }>;
  notifications: Array<{
    id: string;
    title: string;
    body: string;
    appId: string;
    read: boolean;
    createdAt: number;
  }>;
  localCustomApps: PublishedCustomApp[];
  customAppStorage: Record<string, Record<string, string>>;
  threads: Record<
    string,
    Array<{
      msgId: string;
      threadId: string;
      senderUid: string;
      senderUsername: string;
      body: string;
      mediaId?: string;
      mediaStatus?: 'available' | 'expired_not_downloaded';
      pin?: { u: number; v: number; label?: string } | null;
      createdAt: number;
    }>
  >;
  calls: Array<{
    callId: string;
    callerUid: string;
    callerUsername: string;
    calleeUid: string;
    calleeUsername: string;
    state: CallState;
    updatedAt: number;
  }>;
  incidents911: Array<{
    incidentId: string;
    reporterUid: string;
    reporterUsername: string;
    targetService: EmergencyServiceTarget;
    category: string;
    description: string;
    pin?: { u: number; v: number; label?: string } | null;
    status: string;
    createdAt: number;
    updatedAt: number;
    messages: Array<{
      msgId: string;
      senderUid: string;
      senderUsername: string;
      body: string;
      createdAt: number;
    }>;
  }>;
  walletLedger: WalletLedgerEntry[];
  walletBalance: number;
  vaultStatus: {
    encryptionAvailable: boolean;
    persistenceMode: 'dpapi' | 'memory_only';
    hasPairingCredentials: boolean;
  };
  firebaseConnected: boolean;
  hostStatus: HostBridgeStatus;
  calibration: {
    verified: boolean;
    anchorCount: number;
    lastReason: string | null;
  };
  livePlayers: PlayerTelemetryDto[];
  media: LocalMediaItemView[];
  serverCustomApps: PublishedCustomApp[];
  captureConsentGranted: boolean;
  softwareUpdate: {
    installedVersion: string;
    installedBuild: string;
    installedReleaseId: string;
    activeOtaDir: string | null;
    lastCheckedAt: number | null;
    updateAvailable: boolean;
    availableUpdate: SoftwareUpdateRelease | null;
    history: Array<{
      releaseId: string;
      version: string;
      buildNumber: string;
      installedAt: number;
    }>;
  };
}

export interface PhoneBridgeApi {
  windowAction: (action: 'minimize' | 'close') => Promise<void>;
  setWindowFolded: (folded: boolean) => Promise<void>;
  setMousePassthrough: (ignore: boolean) => void;
  windowDragStart: () => void;
  windowDragMove: () => void;
  windowDragEnd: () => void;
  getSnapshot: () => Promise<PhoneSnapshotView>;
  completeOnboarding: (input: {
    theme: LcThemeMode;
    textScale: LcTextScale;
    pin: string;
    username?: string;
  }) => Promise<PhoneSnapshotView>;
  unlockPin: (pin: string) => Promise<{ ok: boolean; snapshot: PhoneSnapshotView }>;
  lock: () => Promise<PhoneSnapshotView>;
  updatePreferences: (patch: Partial<PhoneSnapshotView['preferences']>) => Promise<PhoneSnapshotView>;
  updateHomeLayout: (layout: PhoneSnapshotView['homeLayout']) => Promise<PhoneSnapshotView>;
  setCaptureConsent: (granted: boolean) => Promise<{ granted: boolean }>;
  listCaptureSources: () => Promise<Array<{ id: string; name: string; thumbnailDataUrl: string }>>;
  savePhotoBytes: (input: { mediaId: string; bytes: Uint8Array; label: string }) => Promise<PhoneSnapshotView>;
  mutateMedia: (input: {
    mediaId: string;
    action: 'favorite' | 'rotate' | 'softDelete' | 'restore' | 'permanentDelete' | 'crop';
  }) => Promise<PhoneSnapshotView>;
  exportMedia: (mediaId: string) => Promise<{ canceled: boolean; filePath?: string }>;
  sendMessage: (input: {
    threadId: string;
    body: string;
    attachMediaId?: string;
    pin?: { u: number; v: number; label?: string };
  }) => Promise<PhoneSnapshotView>;
  toggleThreadMute: (threadId: string) => Promise<PhoneSnapshotView>;
  startCall: (input: { calleeUid: string; calleeUsername: string }) => Promise<PhoneSnapshotView>;
  transitionCall: (input: { callId: string; nextState: CallState }) => Promise<PhoneSnapshotView>;
  create911: (input: {
    targetService: EmergencyServiceTarget;
    category: string;
    description: string;
    pin?: { u: number; v: number; label?: string } | null;
  }) => Promise<PhoneSnapshotView>;
  add911Message: (input: { incidentId: string; body: string }) => Promise<PhoneSnapshotView>;
  upsertContact: (input: {
    id?: string;
    name: string;
    username: string;
    roleLabel: string;
    phoneTag: string;
    notes: string;
  }) => Promise<PhoneSnapshotView>;
  deleteContact: (id: string) => Promise<PhoneSnapshotView>;
  upsertNote: (input: { id?: string; title: string; body: string }) => Promise<PhoneSnapshotView>;
  deleteNote: (id: string) => Promise<PhoneSnapshotView>;
  addCalendarEvent: (input: { title: string; dateIso: string; notes: string }) => Promise<PhoneSnapshotView>;
  deleteCalendarEvent: (id: string) => Promise<PhoneSnapshotView>;
  addReminder: (input: { title: string; dueAt: number }) => Promise<PhoneSnapshotView>;
  toggleReminder: (id: string) => Promise<PhoneSnapshotView>;
  deleteReminder: (id: string) => Promise<PhoneSnapshotView>;
  markAllNotificationsRead: () => Promise<PhoneSnapshotView>;
  transferPoints: (input: { toUid: string; amount: number; memo: string }) => Promise<PhoneSnapshotView>;
  installCustomApp: (html: string) => Promise<PhoneSnapshotView>;
  removeCustomApp: (appId: string) => Promise<PhoneSnapshotView>;
  setCustomAppStorage: (input: { appId: string; key: string; value: string }) => Promise<PhoneSnapshotView>;
  exportBackup: () => Promise<string>;
  importBackup: (json: string) => Promise<PhoneSnapshotView>;
  savePairing: (input: {
    uid: string;
    username: string;
    pairingToken: string;
    firebaseConfig: {
      apiKey: string;
      authDomain: string;
      databaseURL: string;
      projectId: string;
      appId: string;
    };
  }) => Promise<PhoneSnapshotView>;
  joinServer: (input: {
    username: string;
    serverCode: string;
    inviteCode: string;
  }) => Promise<PhoneSnapshotView>;
  importCustomAppFile: () => Promise<{ canceled: boolean; snapshot?: PhoneSnapshotView }>;
  checkSoftwareUpdate: () => Promise<PhoneSnapshotView>;
  installSoftwareUpdate: () => Promise<{ snapshot: PhoneSnapshotView; requiresReload: boolean }>;
}

export interface LibertyConnectPhoneBridge {
  appId: 'phone';
  getRuntimeInfo: () => Promise<{
    appId: 'phone';
    protocolVersion: number;
    userDataPath: string;
    sandbox: boolean;
    contextIsolation: boolean;
    nodeIntegration: boolean;
    headless: boolean;
  }>;
  phone: PhoneBridgeApi;
}

export function getPhoneBridge(): LibertyConnectPhoneBridge | undefined {
  return (window as unknown as { libertyConnect?: LibertyConnectPhoneBridge }).libertyConnect;
}
