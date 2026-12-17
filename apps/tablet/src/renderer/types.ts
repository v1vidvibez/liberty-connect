import type {
  ClientAssignableRole,
  CommandReceipt,
  HostBridgeStatus,
  MdtRecord,
  PlayerTelemetryDto,
  RecordKind,
  UnitStatus,
} from '@liberty-connect/protocol';

export type CadWorkflowAction =
  | 'acknowledge'
  | 'accept'
  | 'en_route'
  | 'on_scene'
  | 'request_assistance'
  | 'resolve'
  | 'close';

export interface CadIncidentView {
  incidentId: string;
  reporterUid: string;
  reporterUsername: string;
  targetService: 'police' | 'fire_ems' | 'both';
  priority: 'routine' | 'high' | 'critical';
  category: string;
  description: string;
  pin?: { u: number; v: number; label?: string } | null;
  status: string;
  assignedUnitUid: string | null;
  assignedUnitName: string | null;
  assistanceRequested: boolean;
  privateNotes: Array<{ id: string; authorUsername: string; body: string; createdAt: number }>;
  messages: Array<{ msgId: string; senderUid: string; senderUsername: string; body: string; createdAt: number }>;
  auditTrail: Array<{ action: string; actorUsername: string; timestamp: number; detail: string }>;
  createdAt: number;
  updatedAt: number;
}

export interface TabletRecordView extends MdtRecord {
  archived: boolean;
}

export interface ReportTemplateView {
  id: string;
  name: string;
  kind: RecordKind;
  subjectHint: string;
  bodyTemplate: string;
}

export type TabletAgency = 'pd' | 'sheriff' | 'fire' | 'ems' | 'civilian';

export interface TabletSnapshotView {
  uid: string;
  username: string;
  role: ClientAssignableRole;
  agency: TabletAgency;
  callsign: string | null;
  signedIn: boolean;
  accessDenied: boolean;
  denialReason: string | null;
  theme: 'dark' | 'light';
  unitStatus: UnitStatus;
  hostStatus: HostBridgeStatus;
  calibration: {
    verified: boolean;
    anchorCount: number;
    lastReason: string | null;
  };
  activeMapDestination: { u: number; v: number; label: string } | null;
  incidents: CadIncidentView[];
  records: TabletRecordView[];
  unitRoster: Array<{
    uid: string;
    username: string;
    role: ClientAssignableRole;
    status: UnitStatus;
    companionOnly: true;
    updatedAt: number;
  }>;
  livePlayers: PlayerTelemetryDto[];
  commandReceipts: CommandReceipt[];
  shiftNotes: string[];
  quickDms: Array<{
    id: string;
    fromUsername: string;
    toUsername: string;
    body: string;
    createdAt: number;
  }>;
  reportTemplates: ReportTemplateView[];
  vaultStatus: {
    encryptionAvailable: boolean;
    persistenceMode: 'dpapi' | 'memory_only';
    hasPairingCredentials: boolean;
  };
  firebaseConnected: boolean;
}

export interface TabletBridgeApi {
  getSnapshot: () => Promise<TabletSnapshotView>;
  setTheme: (theme: 'dark' | 'light') => Promise<TabletSnapshotView>;
  setUnitStatus: (status: UnitStatus) => Promise<TabletSnapshotView>;
  advanceIncident: (input: {
    incidentId: string;
    action: CadWorkflowAction;
  }) => Promise<TabletSnapshotView>;
  attachPrivateNote: (input: { incidentId: string; body: string }) => Promise<TabletSnapshotView>;
  addIncidentMessage: (input: { incidentId: string; body: string }) => Promise<TabletSnapshotView>;
  setMapDestination: (
    pin: { u: number; v: number; label: string } | null,
  ) => Promise<TabletSnapshotView>;
  createRecord: (input: {
    kind: RecordKind;
    title: string;
    subject: string;
    details: string;
  }) => Promise<TabletSnapshotView>;
  updateRecord: (input: {
    recordId: string;
    title?: string;
    subject?: string;
    details?: string;
    editSummary: string;
  }) => Promise<TabletSnapshotView>;
  archiveRecord: (input: { recordId: string; archived: boolean }) => Promise<TabletSnapshotView>;
  deleteRecord: (recordId: string) => Promise<TabletSnapshotView>;
  addShiftNote: (text: string) => Promise<TabletSnapshotView>;
  sendQuickDm: (input: { toUsername: string; body: string }) => Promise<TabletSnapshotView>;
  submitCommand: (cmd: string) => Promise<TabletSnapshotView>;
  confirmCommandEffect: (receiptId: string) => Promise<TabletSnapshotView>;
  savePairing: (input: {
    uid: string;
    username: string;
    role: ClientAssignableRole;
    pairingToken: string;
    firebaseConfig: {
      apiKey: string;
      authDomain: string;
      databaseURL: string;
      projectId: string;
      appId: string;
    };
  }) => Promise<TabletSnapshotView>;
  joinServer: (input: {
    username: string;
    serverCode: string;
    inviteCode: string;
  }) => Promise<TabletSnapshotView>;
  signOut: () => Promise<TabletSnapshotView>;
  windowAction: (action: 'minimize' | 'maximize' | 'close') => Promise<void>;
}

export interface LibertyConnectTabletBridge {
  appId: 'tablet';
  getRuntimeInfo: () => Promise<{
    appId: 'tablet';
    protocolVersion: number;
    userDataPath: string;
    sandbox: boolean;
    contextIsolation: boolean;
    nodeIntegration: boolean;
    headless: boolean;
  }>;
  tablet: TabletBridgeApi;
}

export function getTabletBridge(): LibertyConnectTabletBridge | undefined {
  return (window as unknown as { libertyConnect?: LibertyConnectTabletBridge }).libertyConnect;
}
