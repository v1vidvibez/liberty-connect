import type {
  AccountStatus,
  AgencyType,
  ClientAssignableRole,
  CommandReceipt,
  InviteRecord,
  ManagedAccount,
  PlayerTelemetryDto,
  PublishedCustomApp,
  ServerConfig,
  SoftwareUpdateRelease,
  WalletLedgerEntry,
} from '@liberty-connect/protocol';

export interface HostSnapshotView {
  wizardCompleted: boolean;
  standaloneMode: boolean;
  serverId: string | null;
  firebaseConnected: boolean;
  firebaseConfig: {
    apiKey: string;
    authDomain: string;
    databaseURL: string;
    projectId: string;
    appId: string;
  } | null;
  vaultStatus: {
    encryptionAvailable: boolean;
    persistenceMode: 'dpapi' | 'memory_only';
    hasServerKey: boolean;
    hasFirebaseAuth: boolean;
  };
  bridgeStatus: 'live' | 'standby';
  bridgeBanner: string;
  pollingActive: boolean;
  erlcTelemetry: {
    lastSyncAt: number | null;
    lastHttpStatus: number | null;
    lastErrorCode: number | null;
    rateLimitBackoffUntil: number | null;
    consecutiveErrors: number;
  };
  serverInfo: {
    serverName: string | null;
    currentPlayers: number;
    maxPlayers: number;
  };
  livePlayers: PlayerTelemetryDto[];
  managedAccounts: ManagedAccount[];
  pairedDevices: Array<{
    uid: string;
    username: string;
    role: ClientAssignableRole;
    overrideRole: ClientAssignableRole | null;
    deviceName: string;
    deviceType: 'phone' | 'tablet';
    pairedAt: number;
    updatedAt: number;
  }>;
  invites: InviteRecord[];
  commandReceipts: CommandReceipt[];
  calibration: {
    verified: boolean;
    anchorCount: number;
    calibration: {
      sampleCount: number;
      rmsResidualPx: number;
      maxResidualPx: number;
      scalePxPerWorld: number;
      verifiedAt: number;
      source: 'auto-anchor';
    } | null;
    lastReason: string | null;
    updatedAt: number;
  };
  serverConfig: ServerConfig;
  customApps: PublishedCustomApp[];
  globalSoftwareUpdate: SoftwareUpdateRelease | null;
  publishedSoftwareUpdate: SoftwareUpdateRelease | null;
  lastError: string | null;
}

export interface LibertyConnectHostApi {
  getSnapshot: () => Promise<HostSnapshotView>;
  quickStartServer: (serverName: string) => Promise<{ serverId: string; cloudConnected: boolean }>;
  connectFirebase: (input: {
    config: {
      apiKey: string;
      authDomain: string;
      databaseURL: string;
      projectId: string;
      appId: string;
    };
    authSecret: {
      mode: 'anonymous' | 'email_password';
      email?: string;
      password?: string;
    };
  }) => Promise<{ uid: string }>;
  setServerKey: (key: string) => Promise<HostSnapshotView['vaultStatus']>;
  clearServerKey: () => Promise<HostSnapshotView['vaultStatus']>;
  skipToStandalone: () => Promise<{ ok: true }>;
  completeWizard: () => Promise<{ ok: true }>;
  testErlcConnection: () => Promise<{
    serverName: string;
    currentPlayers: number;
    maxPlayers: number;
  }>;
  startPolling: () => Promise<{ ok: true }>;
  stopPolling: () => Promise<{ ok: true }>;
  createAccount: (input: {
    username: string;
    callsign?: string;
    badgeNumber?: string;
    agency?: AgencyType;
    walletBalance?: number;
    status?: AccountStatus;
    notes?: string;
  }) => Promise<ManagedAccount>;
  updateAccount: (input: {
    uid: string;
    username?: string;
    callsign?: string;
    badgeNumber?: string;
    agency?: AgencyType;
    walletBalance?: number;
    status?: AccountStatus;
    notes?: string;
  }) => Promise<ManagedAccount>;
  deleteAccount: (uid: string) => Promise<{ ok: true }>;
  createInvite: (input: {
    username: string;
    deviceType: 'phone' | 'tablet' | 'any';
    ttlMinutes: number;
  }) => Promise<{
    inviteId: string;
    code: string;
    username: string;
    deviceType: 'phone' | 'tablet' | 'any';
    expiresAt: number;
  }>;
  setUserRole: (input: {
    uid: string;
    overrideRole: ClientAssignableRole | null;
  }) => Promise<unknown>;
  revokeDevice: (uid: string) => Promise<{ ok: true }>;
  grantWalletPoints: (input: {
    toUid: string;
    amount: number;
    memo: string;
  }) => Promise<WalletLedgerEntry>;
  executeCommand: (cmd: string) => Promise<CommandReceipt>;
  updateServerConfig: (patch: Partial<ServerConfig>) => Promise<ServerConfig>;
  stageAppPreview: (html: string) => Promise<{ url: string }>;
  publishCustomApp: (html: string) => Promise<PublishedCustomApp>;
  removeCustomApp: (appId: string) => Promise<{ ok: true }>;
  resetCalibration: () => Promise<HostSnapshotView['calibration']>;
  approveSoftwareUpdate: (override?: {
    releaseId?: string;
    version?: string;
    buildNumber?: string;
    title?: string;
    releaseNotes?: string;
    sizeLabel?: string;
    bundleUrl?: string | null;
    bundleSha256?: string | null;
    publishedBy?: string;
  }) => Promise<SoftwareUpdateRelease>;
  importUpdateManifest: () => Promise<{ canceled: boolean; release?: SoftwareUpdateRelease }>;
  clearSoftwareUpdate: () => Promise<{ ok: true }>;
}

export interface LibertyConnectBridge {
  appId: 'host';
  getRuntimeInfo: () => Promise<{
    appId: 'host';
    protocolVersion: number;
    userDataPath: string;
    sandbox: boolean;
    contextIsolation: boolean;
    nodeIntegration: boolean;
  }>;
  host: LibertyConnectHostApi;
}

export function getHostBridge(): LibertyConnectBridge | undefined {
  return (window as unknown as { libertyConnect?: LibertyConnectBridge }).libertyConnect;
}
