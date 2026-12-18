import { randomBytes } from 'node:crypto';
import type { MapGuide } from '@liberty-connect/map-core';
import {
  AgencyTypeSchema,
  EphemeralMediaRelayService,
  ErrorCode,
  HOST_LIVE_BANNER,
  HOST_STANDBY_BANNER,
  ManagedAccountSchema,
  ProtocolError,
  RtdbPaths,
  ServerConfigSchema,
  SoftwareUpdateReleaseSchema,
  agencyToRole,
  can,
  inferAgencyFromTeamOrName,
  isCloudConfigReady,
  parseAndValidateLcAppHtml,
  type AccountStatus,
  type ActorContext,
  type AgencyType,
  type ClientAssignableRole,
  type CommandReceipt,
  type InviteRecord,
  type ManagedAccount,
  type PlayerTelemetryDto,
  type PublishedCustomApp,
  type ServerConfig,
  type SharedCloudConfig,
  type SoftwareUpdateRelease,
  type StateStore,
  type Unsubscribe,
  type WalletLedgerEntry,
} from '@liberty-connect/protocol';
import { CalibrationRunner, type PublishedCalibrationState } from './calibrationRunner.js';
import { CommandService } from './commandService.js';
import { ErlcApiV2Client, type ErlcClientTelemetry } from './erlcClient.js';
import {
  FirebaseConfigSchema,
  HostPresenceService,
  type FirebaseConfig,
} from './firebaseAdapter.js';
import {
  PairingService,
  type IssuedInvite,
  type PairedDeviceRecord,
} from './pairingService.js';
import type { FirebaseAuthSecret, HostSecretVault, VaultStatus } from './vault.js';

export interface HostAppSettings {
  wizardCompleted: boolean;
  standaloneMode: boolean;
  serverId: string | null;
  firebaseConfig: FirebaseConfig | null;
  serverConfig: ServerConfig;
  managedAccounts: ManagedAccount[];
  localCustomApps: PublishedCustomApp[];
  publishedSoftwareUpdate: SoftwareUpdateRelease | null;
}

export interface CreateAccountInput {
  username: string;
  callsign?: string;
  badgeNumber?: string;
  agency?: AgencyType;
  walletBalance?: number;
  status?: AccountStatus;
  notes?: string;
}

export interface UpdateAccountInput {
  uid: string;
  username?: string;
  callsign?: string;
  badgeNumber?: string;
  agency?: AgencyType;
  walletBalance?: number;
  status?: AccountStatus;
  notes?: string;
}

export interface HostSnapshotView {
  wizardCompleted: boolean;
  standaloneMode: boolean;
  serverId: string | null;
  firebaseConnected: boolean;
  firebaseConfig: FirebaseConfig | null;
  vaultStatus: VaultStatus;
  bridgeStatus: 'live' | 'standby';
  bridgeBanner: string;
  pollingActive: boolean;
  erlcTelemetry: ErlcClientTelemetry;
  serverInfo: {
    serverName: string | null;
    currentPlayers: number;
    maxPlayers: number;
  };
  livePlayers: PlayerTelemetryDto[];
  managedAccounts: ManagedAccount[];
  pairedDevices: PairedDeviceRecord[];
  invites: InviteRecord[];
  commandReceipts: CommandReceipt[];
  calibration: PublishedCalibrationState;
  serverConfig: ServerConfig;
  customApps: PublishedCustomApp[];
  globalSoftwareUpdate: SoftwareUpdateRelease | null;
  publishedSoftwareUpdate: SoftwareUpdateRelease | null;
  lastError: string | null;
}

export interface HostControllerDeps {
  vault: HostSecretVault;
  store: StateStore;
  guide: MapGuide;
  hostUid?: string;
  erlcBaseUrl?: string;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  now?: () => number;
  initialSettings?: Partial<HostAppSettings>;
  persistedCalibration?: unknown;
  connectFirebaseFn?: (config: FirebaseConfig, authSecret: FirebaseAuthSecret) => Promise<{ uid: string }>;
  disconnectFirebaseFn?: () => Promise<void>;
  persistSettingsFn?: (settings: HostAppSettings) => void;
}

const DEFAULT_SERVER_CONFIG: ServerConfig = ServerConfigSchema.parse({
  serverName: 'Liberty Connect Private Server',
});

export class HostController {
  private readonly vault: HostSecretVault;
  private readonly store: StateStore;
  private readonly now: () => number;
  private hostActor: ActorContext;
  private readonly erlcClient: ErlcApiV2Client;
  private readonly presence: HostPresenceService;
  private readonly pairing: PairingService;
  private readonly commandService: CommandService;
  private readonly calibration: CalibrationRunner;
  private readonly mediaRelay: EphemeralMediaRelayService;
  private readonly connectFirebaseFn:
    | ((config: FirebaseConfig, authSecret: FirebaseAuthSecret) => Promise<{ uid: string }>)
    | undefined;
  private readonly disconnectFirebaseFn: (() => Promise<void>) | undefined;
  private readonly persistSettingsFn: ((settings: HostAppSettings) => void) | undefined;

  private settings: HostAppSettings;
  private firebaseConnected = false;
  private bridgeStatus: 'live' | 'standby' = 'standby';
  private pollingTimer: ReturnType<typeof setInterval> | null = null;
  private livePlayers: PlayerTelemetryDto[] = [];
  private serverInfo: { serverName: string | null; currentPlayers: number; maxPlayers: number } = {
    serverName: null,
    currentPlayers: 0,
    maxPlayers: 0,
  };
  private lastTelemetryHash = '';
  private lastTelemetryWriteAt = 0;
  private lastError: string | null = null;
  private globalSoftwareUpdate: SoftwareUpdateRelease | null = null;
  private globalUpdateUnsub: Unsubscribe | null = null;

  constructor(deps: HostControllerDeps) {
    this.vault = deps.vault;
    this.store = deps.store;
    this.now = deps.now ?? (() => Date.now());
    this.connectFirebaseFn = deps.connectFirebaseFn;
    this.disconnectFirebaseFn = deps.disconnectFirebaseFn;
    this.persistSettingsFn = deps.persistSettingsFn;

    this.hostActor = {
      uid: deps.hostUid ?? 'host-local',
      role: 'owner_host',
      isHost: true,
    };

    this.settings = {
      wizardCompleted: deps.initialSettings?.wizardCompleted ?? false,
      standaloneMode: deps.initialSettings?.standaloneMode ?? false,
      serverId: deps.initialSettings?.serverId ?? null,
      firebaseConfig: deps.initialSettings?.firebaseConfig ?? null,
      serverConfig: deps.initialSettings?.serverConfig ?? DEFAULT_SERVER_CONFIG,
      managedAccounts: Array.isArray(deps.initialSettings?.managedAccounts)
        ? deps.initialSettings.managedAccounts
            .map((a) => ManagedAccountSchema.safeParse(a))
            .filter((r): r is { success: true; data: ManagedAccount } => r.success)
            .map((r) => r.data)
        : [],
      localCustomApps: Array.isArray(deps.initialSettings?.localCustomApps)
        ? deps.initialSettings.localCustomApps
        : [],
      publishedSoftwareUpdate: (() => {
        if (!deps.initialSettings?.publishedSoftwareUpdate) return null;
        const parsed = SoftwareUpdateReleaseSchema.safeParse(
          deps.initialSettings.publishedSoftwareUpdate,
        );
        return parsed.success ? parsed.data : null;
      })(),
    };

    this.erlcClient = new ErlcApiV2Client({
      ...(deps.erlcBaseUrl ? { baseUrl: deps.erlcBaseUrl } : {}),
      getServerKey: () => this.vault.getServerKey(),
      ...(deps.fetchFn ? { fetchFn: deps.fetchFn } : {}),
      ...(deps.sleepFn ? { sleepFn: deps.sleepFn } : {}),
      now: this.now,
    });

    this.presence = new HostPresenceService({
      store: this.store,
      hostActor: this.hostActor,
      now: this.now,
    });

    this.pairing = new PairingService({
      store: this.store,
      hostActor: this.hostActor,
      getHmacKey: () => this.vault.getOrCreateInviteHmacKey(),
      now: this.now,
    });

    this.commandService = new CommandService({
      erlcClient: this.erlcClient,
      allowedPrefixes: this.settings.serverConfig.allowedCommandPrefixes,
      now: this.now,
    });

    this.calibration = new CalibrationRunner({
      guide: deps.guide,
      store: this.store,
      hostActor: this.hostActor,
      ...(deps.persistedCalibration !== undefined
        ? { persistedCalibration: deps.persistedCalibration }
        : {}),
      now: this.now,
    });

    this.mediaRelay = new EphemeralMediaRelayService({
      store: this.store,
      now: this.now,
    });
  }

  private saveSettings(): void {
    this.persistSettingsFn?.(this.settings);
  }

  private isStoreDisconnectedError(err: unknown): boolean {
    return err instanceof Error && /not connected/i.test(err.message);
  }

  private async syncAccountToStore(account: ManagedAccount): Promise<void> {
    try {
      const existingRole = await this.store.get<Record<string, unknown>>(
        this.hostActor,
        RtdbPaths.role(account.uid),
      );
      await this.store.set(this.hostActor, RtdbPaths.role(account.uid), {
        ...(existingRole ?? {}),
        uid: account.uid,
        username: account.username,
        agency: account.agency,
        role: account.role,
        overrideRole: account.role,
        callsign: account.callsign,
        badgeNumber: account.badgeNumber,
        status: account.status,
        isHost: false,
        updatedAt: account.updatedAt,
      });
      await this.store.set(this.hostActor, RtdbPaths.publicDirectory(account.uid), {
        uid: account.uid,
        username: account.username,
        agency: account.agency,
        role: account.role,
        callsign: account.callsign,
        status: account.status,
        deviceType: (existingRole?.deviceType as 'phone' | 'tablet' | undefined) ?? 'phone',
        updatedAt: account.updatedAt,
      });
      await this.store.set(this.hostActor, RtdbPaths.userWallet(account.uid), {
        balance: account.walletBalance,
        updatedAt: account.updatedAt,
      });
    } catch (err) {
      if (!this.isStoreDisconnectedError(err)) {
        throw err;
      }
    }
  }

  async createAccount(input: CreateAccountInput): Promise<ManagedAccount> {
    if (!can(this.hostActor.role, 'host.manager', { isHostLocal: this.hostActor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may manage accounts.');
    }
    const cleanUsername = input.username.trim();
    if (cleanUsername.length < 2 || cleanUsername.length > 32) {
      throw new ProtocolError(
        ErrorCode.E_SCHEMA,
        'Roblox username must be 2 to 32 characters.',
      );
    }
    const duplicate = this.settings.managedAccounts.find(
      (acct) => acct.username.toLowerCase() === cleanUsername.toLowerCase(),
    );
    if (duplicate) {
      throw new ProtocolError(
        ErrorCode.E_SCHEMA,
        `An account for "${cleanUsername}" already exists.`,
      );
    }

    const agency = AgencyTypeSchema.parse(input.agency ?? 'civilian');
    const role = agencyToRole(agency);
    const nowMs = this.now();
    const uid = `acct-${randomBytes(6).toString('hex')}`;

    const account = ManagedAccountSchema.parse({
      uid,
      username: cleanUsername,
      callsign: (input.callsign ?? '').trim(),
      badgeNumber: (input.badgeNumber ?? '').trim(),
      agency,
      role,
      walletBalance: Math.max(0, Math.trunc(input.walletBalance ?? 0)),
      status: input.status ?? 'active',
      notes: (input.notes ?? '').trim(),
      createdAt: nowMs,
      updatedAt: nowMs,
    });

    this.settings.managedAccounts = [account, ...this.settings.managedAccounts];
    this.saveSettings();
    await this.syncAccountToStore(account);
    return account;
  }

  async updateAccount(input: UpdateAccountInput): Promise<ManagedAccount> {
    if (!can(this.hostActor.role, 'host.manager', { isHostLocal: this.hostActor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may manage accounts.');
    }
    const idx = this.settings.managedAccounts.findIndex((a) => a.uid === input.uid);
    if (idx === -1) {
      throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Player account not found.');
    }
    const existing = this.settings.managedAccounts[idx]!;
    const nextUsername = input.username !== undefined ? input.username.trim() : existing.username;
    const duplicate = this.settings.managedAccounts.find(
      (acct) =>
        acct.uid !== existing.uid &&
        acct.username.toLowerCase() === nextUsername.toLowerCase(),
    );
    if (duplicate) {
      throw new ProtocolError(
        ErrorCode.E_SCHEMA,
        `Another account already uses username "${nextUsername}".`,
      );
    }

    const nextAgency =
      input.agency !== undefined ? AgencyTypeSchema.parse(input.agency) : existing.agency;
    const nextRole = agencyToRole(nextAgency);
    const nextBalance =
      input.walletBalance !== undefined
        ? Math.max(0, Math.trunc(input.walletBalance))
        : existing.walletBalance;

    const updated = ManagedAccountSchema.parse({
      ...existing,
      username: nextUsername,
      callsign: input.callsign !== undefined ? input.callsign.trim() : existing.callsign,
      badgeNumber:
        input.badgeNumber !== undefined ? input.badgeNumber.trim() : existing.badgeNumber,
      agency: nextAgency,
      role: nextRole,
      walletBalance: nextBalance,
      status: input.status ?? existing.status,
      notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
      updatedAt: this.now(),
    });

    const nextList = [...this.settings.managedAccounts];
    nextList[idx] = updated;
    this.settings.managedAccounts = nextList;
    this.saveSettings();
    await this.syncAccountToStore(updated);
    return updated;
  }

  async deleteAccount(uid: string): Promise<void> {
    if (!can(this.hostActor.role, 'host.manager', { isHostLocal: this.hostActor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may manage accounts.');
    }
    const before = this.settings.managedAccounts.length;
    this.settings.managedAccounts = this.settings.managedAccounts.filter((a) => a.uid !== uid);
    if (this.settings.managedAccounts.length === before) {
      throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Player account not found.');
    }
    this.saveSettings();
    try {
      await this.store.remove(this.hostActor, RtdbPaths.role(uid));
      await this.store.remove(this.hostActor, RtdbPaths.publicDirectory(uid));
    } catch (err) {
      if (!this.isStoreDisconnectedError(err)) {
        throw err;
      }
    }
  }

  getHostActor(): ActorContext {
    return this.hostActor;
  }

  async quickStartServer(
    serverName: string,
    sharedCloud?: SharedCloudConfig | null,
  ): Promise<{ serverId: string; cloudConnected: boolean }> {
    const cleanName = serverName.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Server name must be 2 to 80 characters.');
    }
    const prefix =
      cleanName
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .slice(0, 4) || 'LCRP';
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const serverId = this.settings.serverId ?? `${prefix}-${suffix}`;

    this.settings.serverId = serverId;
    this.settings.serverConfig = ServerConfigSchema.parse({
      ...this.settings.serverConfig,
      serverName: cleanName,
    });

    let cloudConnected = false;
    if (sharedCloud && isCloudConfigReady(sharedCloud)) {
      await this.connectFirebase(sharedCloud, { mode: 'anonymous' });
      cloudConnected = true;
    } else {
      this.settings.standaloneMode = true;
      this.saveSettings();
    }
    return { serverId, cloudConnected };
  }

  async connectFirebase(
    rawConfig: FirebaseConfig,
    authSecret: FirebaseAuthSecret,
  ): Promise<{ uid: string }> {
    const config = FirebaseConfigSchema.parse(rawConfig);
    this.vault.setFirebaseAuthSecret(authSecret);

    let uid = this.hostActor.uid;
    if (this.connectFirebaseFn) {
      const res = await this.connectFirebaseFn(config, authSecret);
      uid = res.uid;
    }

    this.hostActor = { uid, role: 'owner_host', isHost: true };
    this.firebaseConnected = true;
    this.settings.firebaseConfig = config;
    this.saveSettings();

    // Ensure host role node and initial config exist in RTDB
    await this.store.set(this.hostActor, RtdbPaths.role(uid), {
      role: 'owner_host',
      username: 'HostOwner',
      isHost: true,
      updatedAt: this.now(),
    });
    await this.store.set(this.hostActor, RtdbPaths.publicConfig(), this.settings.serverConfig);
    await this.calibration.publishState();
    await this.presence.publishLive(this.erlcClient.getTelemetry().lastSyncAt);
    this.globalUpdateUnsub?.();
    this.globalUpdateUnsub = this.store.subscribe(
      this.hostActor,
      RtdbPaths.globalSoftwareUpdate(),
      (val) => {
        const parsed = SoftwareUpdateReleaseSchema.safeParse(val);
        this.globalSoftwareUpdate = parsed.success ? parsed.data : null;
      },
    );
    try {
      const existingGlobal = await this.store.get<unknown>(
        this.hostActor,
        RtdbPaths.globalSoftwareUpdate(),
      );
      const parsedGlobal = SoftwareUpdateReleaseSchema.safeParse(existingGlobal);
      if (parsedGlobal.success) {
        this.globalSoftwareUpdate = parsedGlobal.data;
      }
    } catch {
      // Optional global feed
    }
    this.bridgeStatus = 'live';
    this.lastError = null;
    return { uid };
  }

  setServerKey(key: string): VaultStatus {
    this.vault.setServerKey(key);
    this.settings.standaloneMode = false;
    this.saveSettings();
    return this.vault.getStatus();
  }

  clearServerKey(): VaultStatus {
    this.vault.clearServerKey();
    this.stopPolling();
    return this.vault.getStatus();
  }

  skipToStandaloneMode(): void {
    this.settings.standaloneMode = true;
    this.stopPolling();
    this.saveSettings();
  }

  completeWizard(): void {
    this.settings.wizardCompleted = true;
    this.saveSettings();
  }

  async testErlcConnection(): Promise<{
    serverName: string;
    currentPlayers: number;
    maxPlayers: number;
  }> {
    const snapshot = await this.erlcClient.getServerSnapshot(['players', 'commandLogs']);
    this.serverInfo = {
      serverName: snapshot.serverName,
      currentPlayers: snapshot.currentPlayers,
      maxPlayers: snapshot.maxPlayers,
    };
    this.livePlayers = snapshot.players;
    this.lastError = null;
    return {
      serverName: snapshot.serverName,
      currentPlayers: snapshot.currentPlayers,
      maxPlayers: snapshot.maxPlayers,
    };
  }

  async pollOnce(): Promise<void> {
    if (!this.vault.getServerKey()) {
      return;
    }

    try {
      const snapshot = await this.erlcClient.getServerSnapshot([
        'players',
        'staff',
        'vehicles',
        'emergencyCalls',
        'commandLogs',
      ]);

      this.serverInfo = {
        serverName: snapshot.serverName,
        currentPlayers: snapshot.currentPlayers,
        maxPlayers: snapshot.maxPlayers,
      };
      this.livePlayers = snapshot.players;
      this.commandService.reconcileWithCommandLogs(snapshot.commandLogs);
      await this.calibration.ingestTelemetry(snapshot.players);

      if (this.firebaseConnected) {
        // Delta-based telemetry write throttle (~2.5s cadence) for Spark quota efficiency
        const current = this.now();
        const telemetryHash = JSON.stringify(
          snapshot.players.map((p) => [
            p.username,
            Math.round(p.x),
            Math.round(p.z),
            p.role,
            p.postal,
          ]),
        );
        const minInterval = this.settings.serverConfig.telemetryPollIntervalMs;
        if (
          telemetryHash !== this.lastTelemetryHash &&
          current - this.lastTelemetryWriteAt >= minInterval
        ) {
          this.lastTelemetryHash = telemetryHash;
          this.lastTelemetryWriteAt = current;
          await this.store.set(this.hostActor, RtdbPaths.publicTelemetry(), {
            players: snapshot.players,
            serverName: snapshot.serverName,
            currentPlayers: snapshot.currentPlayers,
            maxPlayers: snapshot.maxPlayers,
            updatedAt: current,
          });
        }

        // Sync live ER:LC team -> paired device roles (unless Host override is set)
        const devices = await this.pairing.listPairedDevices();
        for (const dev of devices) {
          if (dev.overrideRole !== null) continue;
          const livePlayer = snapshot.players.find((p) => p.username === dev.username);
          if (livePlayer && livePlayer.role !== dev.role) {
            await this.store.set(this.hostActor, RtdbPaths.role(dev.uid), {
              ...dev,
              role: livePlayer.role,
              updatedAt: current,
            });
            await this.store.set(this.hostActor, RtdbPaths.publicDirectory(dev.uid), {
              uid: dev.uid,
              username: dev.username,
              role: livePlayer.role,
              deviceType: dev.deviceType,
              updatedAt: current,
            });
          }
        }

        await this.presence.publishLive(snapshot.fetchedAt);
        await this.mediaRelay.purgeExpiredRelays(this.hostActor);
      }

      this.lastError = null;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  startPolling(): void {
    if (this.pollingTimer) return;
    const intervalMs = Math.max(2000, this.settings.serverConfig.telemetryPollIntervalMs);
    void this.pollOnce();
    this.pollingTimer = setInterval(() => {
      void this.pollOnce();
    }, intervalMs);
  }

  stopPolling(): void {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
  }

  async shutdown(): Promise<void> {
    this.stopPolling();
    this.globalUpdateUnsub?.();
    this.globalUpdateUnsub = null;
    if (this.firebaseConnected) {
      await this.presence.publishStandby(this.erlcClient.getTelemetry().lastSyncAt);
      this.bridgeStatus = 'standby';
      await this.disconnectFirebaseFn?.();
      this.firebaseConnected = false;
    }
  }

  async createInvite(input: {
    username: string;
    deviceType?: 'phone' | 'tablet' | 'any';
    ttlMs?: number;
  }): Promise<IssuedInvite> {
    return this.pairing.createInvite(this.hostActor, input);
  }

  async redeemInvite(
    clientKey: string,
    payload: Parameters<PairingService['redeemInvite']>[1],
    assignedUid: string,
  ): Promise<PairedDeviceRecord> {
    const livePlayer = this.livePlayers.find((p) => p.username === payload.username);
    return this.pairing.redeemInvite(clientKey, payload, assignedUid, livePlayer?.team ?? null);
  }

  async setUserRoleOverride(
    uid: string,
    overrideRole: ClientAssignableRole | null,
  ): Promise<PairedDeviceRecord> {
    const devices = await this.pairing.listPairedDevices();
    const target = devices.find((d) => d.uid === uid);
    const livePlayer = target ? this.livePlayers.find((p) => p.username === target.username) : undefined;
    const updated = await this.pairing.setUserRoleOverride(
      this.hostActor,
      uid,
      overrideRole,
      livePlayer?.team ?? null,
    );
    const acctIdx = this.settings.managedAccounts.findIndex(
      (a) => a.uid === uid || a.username.toLowerCase() === updated.username.toLowerCase(),
    );
    if (acctIdx !== -1) {
      const currentAcct = this.settings.managedAccounts[acctIdx]!;
      const nextAgency =
        agencyToRole(currentAcct.agency) === updated.role
          ? currentAcct.agency
          : inferAgencyFromTeamOrName(livePlayer?.team ?? updated.username, updated.role);
      this.settings.managedAccounts[acctIdx] = {
        ...currentAcct,
        agency: nextAgency,
        role: updated.role,
        updatedAt: this.now(),
      };
      this.saveSettings();
    }
    return updated;
  }

  async revokeDevice(uid: string): Promise<void> {
    await this.pairing.revokeDevice(this.hostActor, uid);
  }

  async grantWalletPoints(toUid: string, amount: number, memo: string): Promise<WalletLedgerEntry> {
    if (!can(this.hostActor.role, 'wallet.grant', { isHostLocal: this.hostActor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may grant RP points.');
    }
    if (!Number.isInteger(amount) || amount <= 0 || amount > 1_000_000) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Grant amount must be an integer 1..1,000,000.');
    }
    const createdAt = this.now();
    const txId = `grant-${createdAt}-${randomBytes(4).toString('hex')}`;
    const entry: WalletLedgerEntry = {
      txId,
      kind: 'grant',
      fromUid: this.hostActor.uid,
      toUid,
      amount,
      memo: memo.trim().slice(0, 200),
      createdAt,
    };

    const acctIdx = this.settings.managedAccounts.findIndex(
      (a) => a.uid === toUid || a.username.toLowerCase() === toUid.toLowerCase(),
    );
    if (acctIdx !== -1) {
      const acct = this.settings.managedAccounts[acctIdx]!;
      const updatedAcct: ManagedAccount = {
        ...acct,
        walletBalance: acct.walletBalance + amount,
        updatedAt: createdAt,
      };
      const nextList = [...this.settings.managedAccounts];
      nextList[acctIdx] = updatedAcct;
      this.settings.managedAccounts = nextList;
      this.saveSettings();
      await this.syncAccountToStore(updatedAcct);
    }

    try {
      await this.store.set(this.hostActor, RtdbPaths.walletLedgerEntry(txId), entry);
    } catch (err) {
      if (!this.isStoreDisconnectedError(err)) {
        throw err;
      }
    }
    return entry;
  }

  async executeHostCommand(command: string): Promise<CommandReceipt> {
    const ts = this.now();
    const nonce = randomBytes(16).toString('base64url');
    return this.commandService.executeCommand(this.hostActor, 'HostOwner', {
      command,
      nonce,
      ts,
    });
  }

  async updateServerConfig(
    patch: { [K in keyof ServerConfig]?: ServerConfig[K] | undefined },
  ): Promise<ServerConfig> {
    const cleaned: Partial<ServerConfig> = {};
    if (patch.serverName !== undefined) cleaned.serverName = patch.serverName;
    if (patch.policeCanReadFireEms !== undefined) {
      cleaned.policeCanReadFireEms = patch.policeCanReadFireEms;
    }
    if (patch.approvedCustomAppDomains !== undefined) {
      cleaned.approvedCustomAppDomains = patch.approvedCustomAppDomains;
    }
    if (patch.allowedCommandPrefixes !== undefined) {
      cleaned.allowedCommandPrefixes = patch.allowedCommandPrefixes;
    }
    if (patch.telemetryPollIntervalMs !== undefined) {
      cleaned.telemetryPollIntervalMs = patch.telemetryPollIntervalMs;
    }
    const next = ServerConfigSchema.parse({
      ...this.settings.serverConfig,
      ...cleaned,
    });
    this.settings.serverConfig = next;
    this.commandService.setAllowedPrefixes(next.allowedCommandPrefixes);
    this.saveSettings();
    if (this.firebaseConnected) {
      await this.store.set(this.hostActor, RtdbPaths.publicConfig(), next);
    }
    return next;
  }

  async publishCustomApp(htmlSource: string): Promise<PublishedCustomApp> {
    if (!can(this.hostActor.role, 'host.customApps.approve', { isHostLocal: this.hostActor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may publish custom apps.');
    }
    const parsed = parseAndValidateLcAppHtml(htmlSource, {
      hostApprovedDomains: this.settings.serverConfig.approvedCustomAppDomains,
    });
    const published: PublishedCustomApp = {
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
      publishedBy: 'HostOwner',
    };
    this.settings.localCustomApps = [
      published,
      ...this.settings.localCustomApps.filter((a) => a.appId !== published.appId),
    ];
    this.saveSettings();
    try {
      await this.store.set(this.hostActor, RtdbPaths.customApp(published.appId), published);
    } catch (err) {
      if (!this.isStoreDisconnectedError(err)) {
        throw err;
      }
    }
    return published;
  }

  async removeCustomApp(appId: string): Promise<void> {
    if (!can(this.hostActor.role, 'host.customApps.approve', { isHostLocal: this.hostActor.isHost })) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Only Host-local owner may remove custom apps.');
    }
    this.settings.localCustomApps = this.settings.localCustomApps.filter((a) => a.appId !== appId);
    this.saveSettings();
    try {
      await this.store.remove(this.hostActor, RtdbPaths.customApp(appId));
    } catch (err) {
      if (!this.isStoreDisconnectedError(err)) {
        throw err;
      }
    }
  }

  async resetCalibration(): Promise<PublishedCalibrationState> {
    return this.calibration.reset();
  }

  receiveGlobalSoftwareUpdate(release: SoftwareUpdateRelease | null): void {
    if (!release) {
      this.globalSoftwareUpdate = null;
      return;
    }
    this.globalSoftwareUpdate = SoftwareUpdateReleaseSchema.parse(release);
  }

  async approveAndPublishSoftwareUpdate(override?: {
    releaseId?: string;
    version?: string;
    buildNumber?: string;
    title?: string;
    releaseNotes?: string;
    sizeLabel?: string;
    bundleUrl?: string | null;
    bundleSha256?: string | null;
    publishedBy?: string;
  }): Promise<SoftwareUpdateRelease> {
    if (!can(this.hostActor.role, 'host.manager', { isHostLocal: this.hostActor.isHost })) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        'Only Host-local owner may publish software updates.',
      );
    }
    const base = override
      ? {
          releaseId:
            override.releaseId ??
            this.globalSoftwareUpdate?.releaseId ??
            `ios-27-${this.now()}`,
          version: override.version ?? this.globalSoftwareUpdate?.version ?? 'iOS 27.1',
          buildNumber: override.buildNumber ?? this.globalSoftwareUpdate?.buildNumber ?? '27B100',
          title: override.title ?? this.globalSoftwareUpdate?.title ?? 'Liberty Connect Phone Update',
          releaseNotes:
            override.releaseNotes ??
            this.globalSoftwareUpdate?.releaseNotes ??
            'Companion reliability, performance, and security improvements.',
          sizeLabel: override.sizeLabel ?? this.globalSoftwareUpdate?.sizeLabel ?? '12.4 MB',
          bundleUrl:
            override.bundleUrl !== undefined
              ? override.bundleUrl
              : (this.globalSoftwareUpdate?.bundleUrl ?? null),
          bundleSha256:
            override.bundleSha256 !== undefined
              ? override.bundleSha256
              : (this.globalSoftwareUpdate?.bundleSha256 ?? null),
          publishedBy:
            override.publishedBy ?? this.globalSoftwareUpdate?.publishedBy ?? 'Liberty Connect',
          publishedAt: this.globalSoftwareUpdate?.publishedAt ?? this.now(),
        }
      : this.globalSoftwareUpdate;

    if (!base) {
      throw new ProtocolError(
        ErrorCode.E_NOT_FOUND,
        'No incoming software update available to approve.',
      );
    }

    const approved = SoftwareUpdateReleaseSchema.parse({
      ...base,
      approvedByHostAt: this.now(),
    });
    this.settings.publishedSoftwareUpdate = approved;
    this.saveSettings();

    try {
      await this.store.set(this.hostActor, RtdbPaths.publicSoftwareUpdate(), approved);
    } catch (err) {
      if (!this.isStoreDisconnectedError(err)) {
        throw err;
      }
    }
    return approved;
  }

  async clearPublishedSoftwareUpdate(): Promise<void> {
    if (!can(this.hostActor.role, 'host.manager', { isHostLocal: this.hostActor.isHost })) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        'Only Host-local owner may clear software updates.',
      );
    }
    this.settings.publishedSoftwareUpdate = null;
    this.saveSettings();
    try {
      await this.store.remove(this.hostActor, RtdbPaths.publicSoftwareUpdate());
    } catch (err) {
      if (!this.isStoreDisconnectedError(err)) {
        throw err;
      }
    }
  }

  async getSnapshot(): Promise<HostSnapshotView> {
    let pairedDevices: PairedDeviceRecord[] = [];
    let invites: InviteRecord[] = [];
    const customAppsMap = new Map<string, PublishedCustomApp>();
    for (const localApp of this.settings.localCustomApps) {
      customAppsMap.set(localApp.appId, localApp);
    }

    if (this.firebaseConnected || this.store instanceof Object) {
      try {
        pairedDevices = await this.pairing.listPairedDevices();
        invites = await this.pairing.listInvites();
        const appKeys = await this.store.listKeys(this.hostActor, RtdbPaths.publicCustomApps());
        for (const id of appKeys) {
          const app = await this.store.get<PublishedCustomApp>(
            this.hostActor,
            RtdbPaths.customApp(id),
          );
          if (app) customAppsMap.set(app.appId, app);
        }
        const remoteGlobal = await this.store.get<unknown>(
          this.hostActor,
          RtdbPaths.globalSoftwareUpdate(),
        );
        const parsedGlobal = SoftwareUpdateReleaseSchema.safeParse(remoteGlobal);
        if (parsedGlobal.success) {
          this.globalSoftwareUpdate = parsedGlobal.data;
        }
        const remotePub = await this.store.get<unknown>(
          this.hostActor,
          RtdbPaths.publicSoftwareUpdate(),
        );
        const parsedPub = SoftwareUpdateReleaseSchema.safeParse(remotePub);
        if (parsedPub.success) {
          this.settings.publishedSoftwareUpdate = parsedPub.data;
        }
      } catch {
        // Store not yet connected
      }
    }

    const customApps = Array.from(customAppsMap.values()).sort(
      (a, b) => b.publishedAt - a.publishedAt,
    );

    return {
      wizardCompleted: this.settings.wizardCompleted,
      standaloneMode: this.settings.standaloneMode,
      serverId: this.settings.serverId,
      firebaseConnected: this.firebaseConnected,
      firebaseConfig: this.settings.firebaseConfig,
      vaultStatus: this.vault.getStatus(),
      bridgeStatus: this.bridgeStatus,
      bridgeBanner: this.bridgeStatus === 'live' ? HOST_LIVE_BANNER : HOST_STANDBY_BANNER,
      pollingActive: this.pollingTimer !== null,
      erlcTelemetry: this.erlcClient.getTelemetry(),
      serverInfo: this.serverInfo,
      livePlayers: [...this.livePlayers],
      managedAccounts: [...this.settings.managedAccounts],
      pairedDevices,
      invites,
      commandReceipts: this.commandService.getReceipts(),
      calibration: this.calibration.getState(),
      serverConfig: this.settings.serverConfig,
      customApps,
      globalSoftwareUpdate: this.globalSoftwareUpdate,
      publishedSoftwareUpdate: this.settings.publishedSoftwareUpdate,
      lastError: this.lastError,
    };
  }
}
