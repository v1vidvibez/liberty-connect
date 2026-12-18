import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  EphemeralMediaRelayService,
  ErrorCode,
  HOST_STANDBY_BANNER,
  InMemoryStateStore,
  ProtocolError,
  canTransitionCallState,
  isCloudConfigReady,
  parseAndValidateLcAppHtml,
  type ActorContext,
  type CallState,
  type ClientAssignableRole,
  type EmergencyIncident,
  type EmergencyServiceTarget,
  type HostBridgeStatus,
  type PlayerTelemetryDto,
  type PublishedCustomApp,
  type SharedCloudConfig,
  type SoftwareUpdateRelease,
  type StateStore,
  type WalletLedgerEntry,
} from '@liberty-connect/protocol';
import {
  buildSafeBackup,
  parseSafeBackup,
  type CalendarEventSchema,
  type ContactEntrySchema,
  type HomeLayoutSchema,
  type NoteEntrySchema,
  type PhonePreferencesSchema,
  type ReminderItemSchema,
} from './backupService.js';
import type { DiskLocalMediaStore, LocalMediaListItem } from './localMediaStore.js';
import {
  hashPin,
  verifyPin,
  type PhoneSecretVault,
  type PhoneVaultStatus,
  type PinLockDiskStore,
} from './securityStore.js';
import type { z } from 'zod';

export type PhonePreferences = z.infer<typeof PhonePreferencesSchema>;
export type HomeLayout = z.infer<typeof HomeLayoutSchema>;
export type ContactEntry = z.infer<typeof ContactEntrySchema>;
export type NoteEntry = z.infer<typeof NoteEntrySchema>;
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;
export type ReminderItem = z.infer<typeof ReminderItemSchema>;

export interface PhoneMessageItem {
  msgId: string;
  threadId: string;
  senderUid: string;
  senderUsername: string;
  body: string;
  mediaId?: string | undefined;
  mediaStatus?: 'available' | 'expired_not_downloaded' | undefined;
  pin?: { u: number; v: number; label?: string | undefined } | null | undefined;
  createdAt: number;
}

export interface CompanionCallRecord {
  callId: string;
  callerUid: string;
  callerUsername: string;
  calleeUid: string;
  calleeUsername: string;
  state: CallState;
  updatedAt: number;
}

export interface PhoneNotificationItem {
  id: string;
  title: string;
  body: string;
  appId: string;
  read: boolean;
  createdAt: number;
}

export interface Incident911Message {
  msgId: string;
  senderUid: string;
  senderUsername: string;
  body: string;
  createdAt: number;
}

export interface PhoneIncidentRecord extends EmergencyIncident {
  messages: Incident911Message[];
}

export interface PersistedSoftwareUpdateState {
  installedVersion: string;
  installedBuild: string;
  installedReleaseId: string;
  activeOtaDir: string | null;
  lastCheckedAt: number | null;
  history: Array<{
    releaseId: string;
    version: string;
    buildNumber: string;
    installedAt: number;
  }>;
}

export interface PersistedPhoneState {
  onboardingCompleted: boolean;
  username: string;
  role: ClientAssignableRole;
  preferences: PhonePreferences;
  homeLayout: HomeLayout;
  mutedThreads: string[];
  contacts: ContactEntry[];
  notes: NoteEntry[];
  calendarEvents: CalendarEvent[];
  reminders: ReminderItem[];
  notifications: PhoneNotificationItem[];
  localCustomApps: PublishedCustomApp[];
  customAppStorage: Record<string, Record<string, string>>;
  threads: Record<string, PhoneMessageItem[]>;
  calls: CompanionCallRecord[];
  incidents911: PhoneIncidentRecord[];
  walletLedger: WalletLedgerEntry[];
  pendingRelayIds: string[];
  softwareUpdate: PersistedSoftwareUpdateState;
}

export interface PhoneStateSnapshot extends PersistedPhoneState {
  hasPin: boolean;
  pinLength: number | null;
  unlocked: boolean;
  vaultStatus: PhoneVaultStatus;
  firebaseConnected: boolean;
  hostStatus: HostBridgeStatus;
  calibration: {
    verified: boolean;
    anchorCount: number;
    lastReason: string | null;
  };
  livePlayers: PlayerTelemetryDto[];
  media: LocalMediaListItem[];
  serverCustomApps: PublishedCustomApp[];
  walletBalance: number;
  captureConsentGranted: boolean;
  softwareUpdate: PersistedSoftwareUpdateState & {
    updateAvailable: boolean;
    availableUpdate: SoftwareUpdateRelease | null;
  };
}

const DEFAULT_APP_ORDER = [
  'messages',
  'calls',
  'emergency911',
  'camera',
  'photos',
  'maps',
  'contacts',
  'notes',
  'calendar',
  'reminders',
  'calculator',
  'wallet',
  'store',
  'settings',
  'connection',
  'notifications',
  'backup',
  'about',
];

const DEFAULT_STATE: PersistedPhoneState = {
  onboardingCompleted: false,
  username: 'LocalPlayer',
  role: 'civilian',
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
    appOrder: DEFAULT_APP_ORDER,
    dock: ['messages', 'calls', 'maps', 'camera'],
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
  threads: {
    lobby: [],
  },
  calls: [],
  incidents911: [],
  walletLedger: [],
  pendingRelayIds: [],
  softwareUpdate: {
    installedVersion: 'iOS 27',
    installedBuild: '27A100',
    installedReleaseId: '27.0.0',
    activeOtaDir: null,
    lastCheckedAt: null,
    history: [],
  },
};

export class PhoneController {
  private readonly statePath: string;
  private readonly pinStore: PinLockDiskStore;
  private readonly vault: PhoneSecretVault;
  private readonly mediaStore: DiskLocalMediaStore;
  private readonly relayStore: StateStore;
  private readonly relayService: EphemeralMediaRelayService;
  private readonly now: () => number;

  private state: PersistedPhoneState;
  private unlocked = false;
  private firebaseConnected = false;
  private captureConsentGranted = false;
  private hostStatus: HostBridgeStatus = {
    status: 'standby',
    bannerText: HOST_STANDBY_BANNER,
    lastHeartbeatAt: null,
    lastSyncAt: null,
    erlcErrorCode: null,
  };
  private calibrationState: {
    verified: boolean;
    anchorCount: number;
    lastReason: string | null;
  } = {
    verified: false,
    anchorCount: 0,
    lastReason: 'Unverified — live markers and live routing hidden until >= 3 anchors verify.',
  };
  private livePlayers: PlayerTelemetryDto[] = [];
  private serverCustomApps: PublishedCustomApp[] = [];
  private availableUpdate: SoftwareUpdateRelease | null = null;

  constructor(options: {
    userDataDir: string;
    pinStore: PinLockDiskStore;
    vault: PhoneSecretVault;
    mediaStore: DiskLocalMediaStore;
    relayStore?: StateStore;
    now?: () => number;
  }) {
    this.statePath = path.join(options.userDataDir, 'phone-state.json');
    this.pinStore = options.pinStore;
    this.vault = options.vault;
    this.mediaStore = options.mediaStore;
    this.now = options.now ?? (() => Date.now());
    this.relayStore = options.relayStore ?? new InMemoryStateStore({ now: this.now });
    this.relayService = new EphemeralMediaRelayService({
      store: this.relayStore,
      now: this.now,
    });
    this.state = this.loadState();
    this.unlocked = !this.pinStore.hasPin() && !this.state.onboardingCompleted;
  }

  private get actor(): ActorContext {
    const creds = this.vault.getPairingCredentials();
    return {
      uid: creds?.uid ?? 'local-phone-uid',
      role: this.state.role,
      isHost: false,
    };
  }

  private loadState(): PersistedPhoneState {
    if (!fs.existsSync(this.statePath)) {
      return structuredClone(DEFAULT_STATE);
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as Partial<PersistedPhoneState>;
      return {
        ...structuredClone(DEFAULT_STATE),
        ...parsed,
        preferences: {
          ...DEFAULT_STATE.preferences,
          ...(parsed.preferences ?? {}),
          shortcuts: {
            ...DEFAULT_STATE.preferences.shortcuts,
            ...(parsed.preferences?.shortcuts ?? {}),
          },
        },
        homeLayout: {
          ...DEFAULT_STATE.homeLayout,
          ...(parsed.homeLayout ?? {}),
        },
        softwareUpdate: {
          ...DEFAULT_STATE.softwareUpdate,
          ...(parsed.softwareUpdate ?? {}),
          history: Array.isArray(parsed.softwareUpdate?.history)
            ? parsed.softwareUpdate.history
            : [],
        },
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
    fs.writeFileSync(this.statePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  private computeWalletBalance(): number {
    const uid = this.actor.uid;
    let total = 0;
    for (const tx of this.state.walletLedger) {
      if (tx.toUid === uid) total += tx.amount;
      if (tx.kind === 'transfer' && tx.fromUid === uid) total -= tx.amount;
    }
    return total;
  }

  getSnapshot(): PhoneStateSnapshot {
    const pinRec = this.pinStore.read();
    return {
      ...structuredClone(this.state),
      hasPin: pinRec !== null,
      pinLength: pinRec ? (pinRec.length ?? 4) : null,
      unlocked: this.unlocked,
      vaultStatus: this.vault.getStatus(),
      firebaseConnected: this.firebaseConnected,
      hostStatus: { ...this.hostStatus },
      calibration: { ...this.calibrationState },
      livePlayers: [...this.livePlayers],
      media: this.mediaStore.listAll(),
      serverCustomApps: [...this.serverCustomApps],
      walletBalance: this.computeWalletBalance(),
      captureConsentGranted: this.captureConsentGranted,
      softwareUpdate: {
        ...structuredClone(this.state.softwareUpdate),
        updateAvailable: Boolean(
          this.availableUpdate &&
            this.availableUpdate.releaseId !== this.state.softwareUpdate.installedReleaseId,
        ),
        availableUpdate: this.availableUpdate ? structuredClone(this.availableUpdate) : null,
      },
    };
  }

  setCaptureConsent(granted: boolean): boolean {
    this.captureConsentGranted = granted;
    return this.captureConsentGranted;
  }

  isCaptureConsentGranted(): boolean {
    return this.captureConsentGranted;
  }

  setupPin(pin: string): void {
    const rec = hashPin(pin, this.now());
    this.pinStore.save(rec);
    this.unlocked = true;
  }

  unlockWithPin(pin: string): boolean {
    const rec = this.pinStore.read();
    if (!rec) {
      this.unlocked = true;
      return true;
    }
    const ok = verifyPin(pin, rec);
    if (ok) {
      this.unlocked = true;
    }
    return ok;
  }

  lockPhone(): void {
    if (this.pinStore.hasPin()) {
      this.unlocked = false;
    }
  }

  completeOnboarding(input: {
    theme: 'dark' | 'light';
    textScale: 'small' | 'default' | 'large' | 'xl';
    pin: string;
    username?: string;
  }): void {
    this.setupPin(input.pin);
    this.state.preferences.theme = input.theme;
    this.state.preferences.textScale = input.textScale;
    if (input.username && input.username.trim().length >= 2) {
      this.state.username = input.username.trim();
    }
    this.state.onboardingCompleted = true;
    this.unlocked = true;
    this.persist();
  }

  updatePreferences(patch: Partial<PhonePreferences>): PhonePreferences {
    this.state.preferences = {
      ...this.state.preferences,
      ...patch,
      shortcuts: {
        ...this.state.preferences.shortcuts,
        ...(patch.shortcuts ?? {}),
      },
    };
    this.persist();
    return this.state.preferences;
  }

  updateHomeLayout(layout: HomeLayout): HomeLayout {
    this.state.homeLayout = layout;
    this.persist();
    return this.state.homeLayout;
  }

  savePairingCredentials(input: {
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
  }): PhoneVaultStatus {
    this.vault.setPairingCredentials(input);
    this.state.username = input.username;
    this.firebaseConnected = true;
    this.persist();
    return this.vault.getStatus();
  }

  joinServer(
    input: { username: string; serverCode: string; inviteCode: string },
    sharedCloud?: SharedCloudConfig | null,
  ): PhoneVaultStatus {
    const cleanUser = input.username.trim();
    const cleanServer = input.serverCode.trim().toUpperCase();
    const cleanInvite = input.inviteCode.trim().toUpperCase();
    const slug = cleanUser.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'player';
    const uid = `player-${slug}-${randomBytes(3).toString('hex')}`;
    const cloudReady = isCloudConfigReady(sharedCloud);
    const firebaseConfig = cloudReady && sharedCloud
      ? {
          apiKey: sharedCloud.apiKey,
          authDomain: sharedCloud.authDomain,
          databaseURL: sharedCloud.databaseURL,
          projectId: sharedCloud.projectId,
          appId: sharedCloud.appId,
        }
      : {
          apiKey: 'local-standalone',
          authDomain: 'local-standalone',
          databaseURL: 'https://local-standalone.invalid',
          projectId: cleanServer.toLowerCase(),
          appId: 'local-standalone',
        };
    this.vault.setPairingCredentials({
      uid,
      username: cleanUser,
      pairingToken: `${cleanServer}:${cleanInvite}`,
      firebaseConfig,
    });
    this.state.username = cleanUser;
    this.firebaseConnected = cloudReady;
    this.persist();
    return this.vault.getStatus();
  }

  setCalibrationNotice(cal: { verified?: boolean; anchorCount?: number; lastReason?: string | null }): void {
    this.calibrationState = {
      verified: cal.verified === true,
      anchorCount: cal.anchorCount ?? 0,
      lastReason: cal.lastReason ?? null,
    };
  }

  setFirebaseConnected(connected: boolean): void {
    this.firebaseConnected = connected;
  }

  applyCloudSync(patch: {
    hostStatus?: HostBridgeStatus;
    livePlayers?: PlayerTelemetryDto[];
    serverCustomApps?: PublishedCustomApp[];
    availableUpdate?: SoftwareUpdateRelease | null;
    calibration?: { verified?: boolean; anchorCount?: number; lastReason?: string | null };
  }): void {
    if (patch.hostStatus) {
      this.hostStatus = { ...patch.hostStatus };
    }
    if (patch.livePlayers) {
      this.livePlayers = [...patch.livePlayers];
    }
    if (patch.serverCustomApps) {
      this.serverCustomApps = [...patch.serverCustomApps];
    }
    if (patch.availableUpdate !== undefined) {
      this.availableUpdate = patch.availableUpdate ? structuredClone(patch.availableUpdate) : null;
    }
    if (patch.calibration) {
      this.setCalibrationNotice(patch.calibration);
    }
  }

  getActiveOtaDir(): string | null {
    return this.state.softwareUpdate.activeOtaDir;
  }

  markUpdateChecked(): void {
    this.state.softwareUpdate.lastCheckedAt = this.now();
    this.persist();
  }

  completeSoftwareUpdateInstall(
    release: SoftwareUpdateRelease,
    otaDir: string | null = null,
  ): void {
    const installedAt = this.now();
    this.state.softwareUpdate = {
      installedVersion: release.version,
      installedBuild: release.buildNumber,
      installedReleaseId: release.releaseId,
      activeOtaDir: otaDir ?? this.state.softwareUpdate.activeOtaDir,
      lastCheckedAt: installedAt,
      history: [
        {
          releaseId: release.releaseId,
          version: release.version,
          buildNumber: release.buildNumber,
          installedAt,
        },
        ...this.state.softwareUpdate.history.filter((h) => h.releaseId !== release.releaseId),
      ].slice(0, 12),
    };
    this.persist();
  }

  // Contacts, Notes, Calendar, Reminders
  upsertContact(contact: Omit<ContactEntry, 'id'> & { id?: string }): ContactEntry {
    const entry: ContactEntry = {
      ...contact,
      id: contact.id ?? `c-${this.now()}-${randomBytes(3).toString('hex')}`,
    };
    const idx = this.state.contacts.findIndex((c) => c.id === entry.id);
    if (idx >= 0) this.state.contacts[idx] = entry;
    else this.state.contacts.unshift(entry);
    this.persist();
    return entry;
  }

  deleteContact(id: string): void {
    this.state.contacts = this.state.contacts.filter((c) => c.id !== id);
    this.persist();
  }

  upsertNote(note: { id?: string; title: string; body: string }): NoteEntry {
    const entry: NoteEntry = {
      id: note.id ?? `n-${this.now()}-${randomBytes(3).toString('hex')}`,
      title: note.title.trim() || 'Untitled Note',
      body: note.body,
      updatedAt: this.now(),
    };
    const idx = this.state.notes.findIndex((n) => n.id === entry.id);
    if (idx >= 0) this.state.notes[idx] = entry;
    else this.state.notes.unshift(entry);
    this.persist();
    return entry;
  }

  deleteNote(id: string): void {
    this.state.notes = this.state.notes.filter((n) => n.id !== id);
    this.persist();
  }

  addCalendarEvent(ev: { title: string; dateIso: string; notes: string }): CalendarEvent {
    const entry: CalendarEvent = {
      id: `cal-${this.now()}-${randomBytes(3).toString('hex')}`,
      title: ev.title.trim(),
      dateIso: ev.dateIso,
      notes: ev.notes,
    };
    this.state.calendarEvents.unshift(entry);
    this.persist();
    return entry;
  }

  deleteCalendarEvent(id: string): void {
    this.state.calendarEvents = this.state.calendarEvents.filter((e) => e.id !== id);
    this.persist();
  }

  addReminder(rem: { title: string; dueAt: number }): ReminderItem {
    const entry: ReminderItem = {
      id: `rem-${this.now()}-${randomBytes(3).toString('hex')}`,
      title: rem.title.trim(),
      dueAt: rem.dueAt,
      completed: false,
    };
    this.state.reminders.unshift(entry);
    this.persist();
    return entry;
  }

  toggleReminder(id: string): void {
    this.state.reminders = this.state.reminders.map((r) =>
      r.id === id ? { ...r, completed: !r.completed } : r,
    );
    this.persist();
  }

  deleteReminder(id: string): void {
    this.state.reminders = this.state.reminders.filter((r) => r.id !== id);
    this.persist();
  }

  // Notifications
  pushNotification(title: string, body: string, appId: string): PhoneNotificationItem {
    const item: PhoneNotificationItem = {
      id: `notif-${this.now()}-${randomBytes(3).toString('hex')}`,
      title,
      body,
      appId,
      read: false,
      createdAt: this.now(),
    };
    this.state.notifications.unshift(item);
    if (this.state.notifications.length > 60) this.state.notifications.pop();
    this.persist();
    return item;
  }

  markAllNotificationsRead(): void {
    this.state.notifications = this.state.notifications.map((n) => ({ ...n, read: true }));
    this.persist();
  }

  // Messages & Ephemeral Media Relay
  async sendMessage(input: {
    threadId: string;
    body: string;
    recipients?: string[];
    attachMediaId?: string;
    pin?: { u: number; v: number; label?: string };
  }): Promise<PhoneMessageItem> {
    const createdAt = this.now();
    const msgId = `msg-${createdAt}-${randomBytes(3).toString('hex')}`;
    let mediaStatus: PhoneMessageItem['mediaStatus'];
    let finalMediaId = input.attachMediaId;

    if (input.attachMediaId) {
      const rec = await this.mediaStore.get(input.attachMediaId);
      if (rec) {
        const recipients =
          input.recipients && input.recipients.length > 0 ? input.recipients : [this.actor.uid];
        const transferId = `relay-${createdAt}-${randomBytes(4).toString('hex')}`;
        await this.relayService.sendPhoto(this.actor, this.mediaStore, {
          transferId,
          recipients,
          isDirectMessage: input.threadId !== 'lobby',
          bytes: rec.bytes,
        });
        this.state.pendingRelayIds.push(transferId);
        finalMediaId = transferId;
        mediaStatus = 'available';
      }
    }

    const msg: PhoneMessageItem = {
      msgId,
      threadId: input.threadId,
      senderUid: this.actor.uid,
      senderUsername: this.state.username,
      body: input.body.trim().slice(0, 2000),
      mediaId: finalMediaId,
      mediaStatus,
      pin: input.pin ?? null,
      createdAt,
    };
    const existing = this.state.threads[input.threadId] ?? [];
    this.state.threads[input.threadId] = [...existing, msg];
    this.persist();
    return msg;
  }

  toggleThreadMute(threadId: string): void {
    const set = new Set(this.state.mutedThreads);
    if (set.has(threadId)) set.delete(threadId);
    else set.add(threadId);
    this.state.mutedThreads = [...set];
    this.persist();
  }

  async sweepExpiredRelays(): Promise<string[]> {
    const purged = await this.relayService.purgeExpiredRelays(
      this.actor,
      this.state.pendingRelayIds,
    );
    if (purged.length > 0) {
      const purgedSet = new Set(purged);
      this.state.pendingRelayIds = this.state.pendingRelayIds.filter((id) => !purgedSet.has(id));
      this.persist();
    }
    return purged;
  }

  // Calls Signaling
  startCall(calleeUid: string, calleeUsername: string): CompanionCallRecord {
    const rec: CompanionCallRecord = {
      callId: `call-${this.now()}-${randomBytes(3).toString('hex')}`,
      callerUid: this.actor.uid,
      callerUsername: this.state.username,
      calleeUid,
      calleeUsername,
      state: 'ringing',
      updatedAt: this.now(),
    };
    this.state.calls.unshift(rec);
    this.persist();
    return rec;
  }

  transitionCall(callId: string, nextState: CallState): CompanionCallRecord {
    const idx = this.state.calls.findIndex((c) => c.callId === callId);
    if (idx < 0) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Call not found.');
    const cur = this.state.calls[idx]!;
    if (!canTransitionCallState(cur.state, nextState)) {
      throw new ProtocolError(
        ErrorCode.E_INVALID_TRANSITION,
        `Invalid call transition ${cur.state} -> ${nextState}.`,
      );
    }
    const updated = { ...cur, state: nextState, updatedAt: this.now() };
    this.state.calls[idx] = updated;
    this.persist();
    return updated;
  }

  // Private 911
  create911Incident(input: {
    targetService: EmergencyServiceTarget;
    category: string;
    description: string;
    pin?: { u: number; v: number; label?: string } | null;
  }): PhoneIncidentRecord {
    const ts = this.now();
    const inc: PhoneIncidentRecord = {
      incidentId: `911-${ts}-${randomBytes(3).toString('hex')}`,
      reporterUid: this.actor.uid,
      reporterUsername: this.state.username,
      targetService: input.targetService,
      category: input.category.trim(),
      description: input.description.trim(),
      pin: input.pin ?? null,
      status: 'open',
      assignedUnitUid: null,
      createdAt: ts,
      updatedAt: ts,
      messages: [],
    };
    this.state.incidents911.unshift(inc);
    this.pushNotification('911 Request Sent', `${inc.category} (${inc.targetService})`, 'emergency911');
    this.persist();
    return inc;
  }

  add911Message(incidentId: string, body: string): Incident911Message {
    const inc = this.state.incidents911.find((i) => i.incidentId === incidentId);
    if (!inc) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Incident not found.');
    const msg: Incident911Message = {
      msgId: `911m-${this.now()}-${randomBytes(3).toString('hex')}`,
      senderUid: this.actor.uid,
      senderUsername: this.state.username,
      body: body.trim().slice(0, 1500),
      createdAt: this.now(),
    };
    inc.messages.push(msg);
    inc.updatedAt = this.now();
    this.persist();
    return msg;
  }

  // Wallet / RP
  grantDemoPoints(amount: number, memo: string): WalletLedgerEntry {
    const entry: WalletLedgerEntry = {
      txId: `rp-${this.now()}-${randomBytes(3).toString('hex')}`,
      kind: 'grant',
      fromUid: 'host-local',
      toUid: this.actor.uid,
      amount,
      memo,
      createdAt: this.now(),
    };
    this.state.walletLedger.unshift(entry);
    this.persist();
    return entry;
  }

  transferPoints(toUid: string, amount: number, memo: string): WalletLedgerEntry {
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Transfer amount must be a positive integer.');
    }
    if (toUid === this.actor.uid) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Cannot transfer RP points to yourself.');
    }
    const bal = this.computeWalletBalance();
    if (amount > bal) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Insufficient Companion RP balance.');
    }
    const entry: WalletLedgerEntry = {
      txId: `tx-${this.now()}-${randomBytes(3).toString('hex')}`,
      kind: 'transfer',
      fromUid: this.actor.uid,
      toUid: toUid.trim(),
      amount,
      memo: memo.trim(),
      createdAt: this.now(),
    };
    this.state.walletLedger.unshift(entry);
    this.persist();
    return entry;
  }

  // Custom Apps (.lcapp.html)
  installCustomAppFromHtml(htmlSource: string): PublishedCustomApp {
    const parsed = parseAndValidateLcAppHtml(htmlSource);
    const app: PublishedCustomApp = {
      appId: parsed.manifest.appId,
      name: parsed.manifest.name,
      version: parsed.manifest.version,
      author: parsed.manifest.author,
      description: parsed.manifest.description,
      permissions: parsed.manifest.permissions,
      approvedDomains: parsed.manifest.approvedDomains,
      storageQuotaBytes: parsed.manifest.storageQuotaBytes,
      htmlSource: parsed.htmlSource,
      sha256: parsed.sha256,
      publishedAt: this.now(),
      publishedBy: this.state.username,
    };
    this.state.localCustomApps = [
      app,
      ...this.state.localCustomApps.filter((a) => a.appId !== app.appId),
    ];
    this.persist();
    return app;
  }

  removeLocalCustomApp(appId: string): void {
    this.state.localCustomApps = this.state.localCustomApps.filter((a) => a.appId !== appId);
    delete this.state.customAppStorage[appId];
    this.persist();
  }

  setCustomAppStorageValue(appId: string, key: string, value: string): void {
    const app =
      this.state.localCustomApps.find((a) => a.appId === appId) ??
      this.serverCustomApps.find((a) => a.appId === appId);
    if (!app) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Custom app not installed.');
    if (!app.permissions.includes('storage.local')) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'App lacks storage.local permission.');
    }
    const bucket = { ...(this.state.customAppStorage[appId] ?? {}), [key]: value };
    const totalBytes = Buffer.byteLength(JSON.stringify(bucket), 'utf8');
    if (totalBytes > app.storageQuotaBytes) {
      throw new ProtocolError(
        ErrorCode.E_TOO_LARGE,
        `App storage quota (${app.storageQuotaBytes} bytes) exceeded.`,
      );
    }
    this.state.customAppStorage[appId] = bucket;
    this.persist();
  }

  // Backup & Restore (strictly excludes PIN, pairing tokens, and secrets)
  exportSafeBackupJson(): string {
    const mediaMeta = this.mediaStore.listAll().map((m) => ({
      mediaId: m.mediaId,
      label: m.label,
      favorite: m.favorite,
      rotationDeg: m.rotationDeg,
      trashedAt: m.trashedAt,
    }));
    const backup = buildSafeBackup({
      exportedAt: this.now(),
      preferences: this.state.preferences,
      homeLayout: this.state.homeLayout,
      contacts: this.state.contacts,
      notes: this.state.notes,
      calendarEvents: this.state.calendarEvents,
      reminders: this.state.reminders,
      mediaIndex: mediaMeta,
    });
    return JSON.stringify(backup, null, 2);
  }

  importSafeBackupJson(jsonText: string): void {
    const backup = parseSafeBackup(jsonText);
    this.state.preferences = backup.preferences;
    this.state.homeLayout = backup.homeLayout;
    this.state.contacts = backup.contacts;
    this.state.notes = backup.notes;
    this.state.calendarEvents = backup.calendarEvents;
    this.state.reminders = backup.reminders;
    this.persist();
  }
}
