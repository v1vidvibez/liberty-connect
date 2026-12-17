import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ErrorCode,
  HOST_STANDBY_BANNER,
  InMemoryStateStore,
  MdtRecordSchema,
  ProtocolError,
  RtdbPaths,
  UnitStatusSchema,
  can,
  isCloudConfigReady,
  type ActorContext,
  type ClientAssignableRole,
  type CommandReceipt,
  type EmergencyIncident,
  type EmergencyServiceTarget,
  type HostBridgeStatus,
  type IncidentStatus,
  type MdtRecord,
  type PlayerTelemetryDto,
  type RecordKind,
  type SharedCloudConfig,
  type StateStore,
  type UnitStatus,
} from '@liberty-connect/protocol';
import type { TabletAgency, TabletSecretVault, TabletVaultStatus } from './tabletVault.js';

export type { TabletAgency };

export function agencyToClientRole(agency: TabletAgency): ClientAssignableRole {
  if (agency === 'pd' || agency === 'sheriff') return 'police';
  if (agency === 'fire' || agency === 'ems') return 'fire_ems';
  return 'civilian';
}

export function inferTabletAgency(
  username: string,
  inviteOrTeam: string,
  explicitRole?: ClientAssignableRole,
): TabletAgency {
  if (explicitRole === 'civilian') return 'civilian';
  const combined = `${username} ${inviteOrTeam}`.toLowerCase();
  if (/\b(civ|civilian|citizen)\b/.test(combined)) return 'civilian';
  if (/\b(sheriff|deputy|lcso|so)\b/.test(combined) || combined.includes('sheriff') || combined.includes('deputy')) {
    return 'sheriff';
  }
  if (/\b(ems|medic|paramedic|lcems|ambulance)\b/.test(combined) || combined.includes('medic') || combined.includes('ems')) {
    return 'ems';
  }
  if (/\b(fire|fd|lcfd|engine|firefighter|rescue|capt)\b/.test(combined) || combined.includes('fire')) {
    return 'fire';
  }
  if (/\b(police|pd|lcpd|officer|patrol|trooper)\b/.test(combined) || combined.includes('police') || combined.includes('officer')) {
    return 'pd';
  }
  if (explicitRole === 'fire_ems') return 'fire';
  if (explicitRole === 'police') return 'pd';
  return 'pd';
}

function defaultAgencyForRole(role: ClientAssignableRole): TabletAgency {
  if (role === 'police') return 'pd';
  if (role === 'fire_ems') return 'fire';
  return 'civilian';
}

export type CadWorkflowAction =
  | 'acknowledge'
  | 'accept'
  | 'en_route'
  | 'on_scene'
  | 'request_assistance'
  | 'resolve'
  | 'close';

export interface CadAuditEntry {
  action: string;
  actorUsername: string;
  timestamp: number;
  detail: string;
}

export interface CadPrivateNote {
  id: string;
  authorUsername: string;
  body: string;
  createdAt: number;
}

export interface CadMessage {
  msgId: string;
  senderUid: string;
  senderUsername: string;
  body: string;
  createdAt: number;
}

export interface CadIncidentRecord extends EmergencyIncident {
  priority: 'routine' | 'high' | 'critical';
  assignedUnitName: string | null;
  assistanceRequested: boolean;
  privateNotes: CadPrivateNote[];
  messages: CadMessage[];
  auditTrail: CadAuditEntry[];
}

export interface TabletRecord extends MdtRecord {
  archived: boolean;
}

export interface UnitRosterEntry {
  uid: string;
  username: string;
  role: ClientAssignableRole;
  status: UnitStatus;
  companionOnly: true;
  updatedAt: number;
}

export interface QuickDmEntry {
  id: string;
  fromUsername: string;
  toUsername: string;
  body: string;
  createdAt: number;
}

export interface ReportTemplate {
  id: string;
  name: string;
  kind: RecordKind;
  subjectHint: string;
  bodyTemplate: string;
}

export const REPORT_TEMPLATES: readonly ReportTemplate[] = [
  {
    id: 'tpl-traffic-stop',
    name: 'Traffic Stop Report',
    kind: 'citation',
    subjectHint: 'Driver / Plate',
    bodyTemplate: 'Location:\nVehicle / Plate:\nViolation:\nDisposition (Warning / Citation):',
  },
  {
    id: 'tpl-arrest',
    name: 'Arrest / Booking Report',
    kind: 'report',
    subjectHint: 'Suspect Username',
    bodyTemplate: 'Charges:\nProbable Cause Summary:\nEvidence Logged:\nTransporting Unit:',
  },
  {
    id: 'tpl-bolo',
    name: 'Active BOLO Alert',
    kind: 'bolo',
    subjectHint: 'Vehicle / Person Description',
    bodyTemplate: 'Last Seen Location:\nDirection of Travel:\nReason / Caution Notes:',
  },
  {
    id: 'tpl-fire-ems',
    name: 'Fire / EMS Run Sheet',
    kind: 'note',
    subjectHint: 'Incident / Patient',
    bodyTemplate: 'Scene Type:\nTreatment / Action Taken:\nTransport Destination:',
  },
];

const DEFAULT_COMMAND_PREFIXES = [':h ', ':m ', ':pm ', ':hint ', ':weather ', ':time '] as const;

interface PersistedTabletLocalState {
  theme: 'dark' | 'light';
  unitStatus: UnitStatus;
  shiftNotes: string[];
  quickDms: QuickDmEntry[];
}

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
  incidents: CadIncidentRecord[];
  records: TabletRecord[];
  unitRoster: UnitRosterEntry[];
  livePlayers: PlayerTelemetryDto[];
  commandReceipts: CommandReceipt[];
  shiftNotes: string[];
  quickDms: QuickDmEntry[];
  reportTemplates: readonly ReportTemplate[];
  vaultStatus: TabletVaultStatus;
  firebaseConnected: boolean;
}

export class TabletController {
  private readonly localPath: string;
  private readonly vault: TabletSecretVault;
  private readonly store: StateStore;
  private readonly now: () => number;

  private uid: string;
  private username: string;
  private role: ClientAssignableRole;
  private agency: TabletAgency;
  private callsign: string | null;
  private signedIn: boolean;
  private firebaseConnected = false;
  private hostStatus: HostBridgeStatus = {
    status: 'standby',
    bannerText: HOST_STANDBY_BANNER,
    lastHeartbeatAt: null,
    lastSyncAt: null,
    erlcErrorCode: null,
  };
  private calibration = {
    verified: false,
    anchorCount: 0,
    lastReason: 'Unverified — live player markers and live routing hidden until >= 3 anchors verify.',
  };
  private activeMapDestination: { u: number; v: number; label: string } | null = null;
  private livePlayers: PlayerTelemetryDto[] = [];
  private commandReceipts: CommandReceipt[] = [];
  private incidentIds = new Set<string>();
  private recordIds = new Set<string>();
  private localState: PersistedTabletLocalState;

  constructor(options: {
    userDataDir: string;
    vault: TabletSecretVault;
    store?: StateStore;
    initialIdentity?: {
      uid: string;
      username: string;
      role: ClientAssignableRole;
      agency?: TabletAgency;
      callsign?: string | null;
    };
    now?: () => number;
  }) {
    this.localPath = path.join(options.userDataDir, 'tablet-local.json');
    this.vault = options.vault;
    this.now = options.now ?? (() => Date.now());
    this.store = options.store ?? new InMemoryStateStore({ now: this.now });

    const savedCreds = this.vault.getPairingCredentials();
    this.signedIn = Boolean(options.initialIdentity || savedCreds);
    this.uid = options.initialIdentity?.uid ?? savedCreds?.uid ?? 'tablet-unpaired-uid';
    this.username = options.initialIdentity?.username ?? savedCreds?.username ?? 'UnpairedUser';
    // Fail-closed: unpaired users default to civilian until Host/Firebase assigns responder role
    this.role = options.initialIdentity?.role ?? savedCreds?.role ?? 'civilian';
    this.agency =
      options.initialIdentity?.agency ??
      savedCreds?.agency ??
      defaultAgencyForRole(this.role);
    this.callsign = options.initialIdentity?.callsign ?? savedCreds?.callsign ?? null;
    this.localState = this.loadLocalState();
  }

  private get actor(): ActorContext {
    return {
      uid: this.uid,
      role: this.role,
      isHost: false,
    };
  }

  private loadLocalState(): PersistedTabletLocalState {
    const defaults: PersistedTabletLocalState = {
      theme: 'dark',
      unitStatus: 'Available',
      shiftNotes: [],
      quickDms: [],
    };
    if (!fs.existsSync(this.localPath)) return defaults;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.localPath, 'utf8')) as Partial<PersistedTabletLocalState>;
      return {
        ...defaults,
        ...parsed,
      };
    } catch {
      return defaults;
    }
  }

  private persistLocal(): void {
    fs.mkdirSync(path.dirname(this.localPath), { recursive: true });
    fs.writeFileSync(this.localPath, JSON.stringify(this.localState, null, 2), 'utf8');
  }

  private assertPoliceOrFire(): void {
    if (this.role !== 'police' && this.role !== 'fire_ems') {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        'Authorized Responders Only — Access Denied',
      );
    }
  }

  private assertPoliceOnly(): void {
    if (!can(this.role, 'mdt.access') || !can(this.role, 'mdt.records.read')) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        'Police/Sheriff MDT permission required.',
      );
    }
  }

  private assertIncidentEligibility(inc: CadIncidentRecord): void {
    if (this.role === 'police') {
      if (inc.targetService === 'police' || inc.targetService === 'both') return;
    } else if (this.role === 'fire_ems') {
      if (inc.targetService === 'fire_ems' || inc.targetService === 'both') return;
    }
    throw new ProtocolError(
      ErrorCode.E_FORBIDDEN,
      'Incident is outside your agency permissions.',
    );
  }

  setHostBridgeStatus(status: HostBridgeStatus): void {
    this.hostStatus = { ...status };
  }

  setRoleForSession(role: ClientAssignableRole, username?: string, agency?: TabletAgency): void {
    this.role = role;
    this.agency = agency ?? defaultAgencyForRole(role);
    this.signedIn = true;
    if (username) this.username = username;
  }

  savePairingCredentials(input: {
    uid: string;
    username: string;
    role: ClientAssignableRole;
    agency?: TabletAgency;
    callsign?: string | null;
    pairingToken: string;
    firebaseConfig: {
      apiKey: string;
      authDomain: string;
      databaseURL: string;
      projectId: string;
      appId: string;
    };
  }): void {
    const resolvedAgency = input.agency ?? inferTabletAgency(input.username, input.pairingToken, input.role);
    this.vault.setPairingCredentials({
      ...input,
      agency: resolvedAgency,
      callsign: input.callsign ?? null,
    });
    this.uid = input.uid;
    this.username = input.username;
    this.role = input.role;
    this.agency = resolvedAgency;
    this.callsign = input.callsign ?? null;
    this.signedIn = true;
    this.firebaseConnected = true;
  }

  joinServer(
    input: {
      username: string;
      serverCode: string;
      inviteCode: string;
      role?: ClientAssignableRole | undefined;
    },
    sharedCloud?: SharedCloudConfig | null,
  ): void {
    const cleanUser = input.username.trim();
    const cleanServer = input.serverCode.trim().toUpperCase();
    const cleanInvite = input.inviteCode.trim().toUpperCase();
    const slug = cleanUser.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'responder';
    const uid = `responder-${slug}-${randomBytes(3).toString('hex')}`;
    const detectedAgency = inferTabletAgency(cleanUser, cleanInvite, input.role);
    const assignedRole: ClientAssignableRole = input.role ?? agencyToClientRole(detectedAgency);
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
      role: assignedRole,
      agency: detectedAgency,
      callsign: null,
      pairingToken: `${cleanServer}:${cleanInvite}`,
      firebaseConfig,
    });
    this.uid = uid;
    this.username = cleanUser;
    this.role = assignedRole;
    this.agency = detectedAgency;
    this.callsign = null;
    this.signedIn = true;
    this.firebaseConnected = cloudReady;
  }

  signOut(): void {
    this.vault.clearPairingCredentials();
    this.uid = 'tablet-unpaired-uid';
    this.username = 'UnpairedUser';
    this.role = 'civilian';
    this.agency = 'civilian';
    this.callsign = null;
    this.signedIn = false;
    this.firebaseConnected = false;
    this.activeMapDestination = null;
  }

  setTheme(theme: 'dark' | 'light'): void {
    this.localState.theme = theme;
    this.persistLocal();
  }

  async setUnitStatus(status: UnitStatus): Promise<UnitStatus> {
    this.assertPoliceOrFire();
    const valid = UnitStatusSchema.parse(status);
    this.localState.unitStatus = valid;
    this.persistLocal();

    const entry: UnitRosterEntry = {
      uid: this.uid,
      username: this.username,
      role: this.role,
      status: valid,
      companionOnly: true,
      updatedAt: this.now(),
    };
    const targetPath =
      this.role === 'police' ? RtdbPaths.policeUnit(this.uid) : RtdbPaths.fireEmsUnit(this.uid);
    await this.store.set(this.actor, targetPath, entry);
    return valid;
  }

  // Seed / Create CAD Incident (test/dispatch helper)
  async seedOrCreateIncident(input: {
    incidentId?: string;
    reporterUid: string;
    reporterUsername: string;
    targetService: EmergencyServiceTarget;
    priority?: 'routine' | 'high' | 'critical';
    category: string;
    description: string;
    pin?: { u: number; v: number; label?: string } | null;
  }): Promise<CadIncidentRecord> {
    const ts = this.now();
    const incidentId = input.incidentId ?? `cad-${ts}-${randomBytes(3).toString('hex')}`;
    const inc: CadIncidentRecord = {
      incidentId,
      reporterUid: input.reporterUid,
      reporterUsername: input.reporterUsername,
      targetService: input.targetService,
      priority: input.priority ?? 'high',
      category: input.category.trim(),
      description: input.description.trim(),
      pin: input.pin ?? null,
      status: 'open',
      assignedUnitUid: null,
      assignedUnitName: null,
      assistanceRequested: false,
      privateNotes: [],
      messages: [],
      auditTrail: [
        {
          action: 'created',
          actorUsername: input.reporterUsername,
          timestamp: ts,
          detail: `Submitted 911 request (${input.targetService})`,
        },
      ],
      createdAt: ts,
      updatedAt: ts,
    };

    // Write as reporter actor (or host) to verify RTDB creation rules
    const writer: ActorContext =
      input.reporterUid === this.uid
        ? this.actor
        : { uid: input.reporterUid, role: 'civilian', isHost: false };
    await this.store.set(writer, RtdbPaths.incident911(incidentId), inc);
    this.incidentIds.add(incidentId);
    return inc;
  }

  async advanceIncident(incidentId: string, action: CadWorkflowAction): Promise<CadIncidentRecord> {
    this.assertPoliceOrFire();
    const inc = await this.store.get<CadIncidentRecord>(
      this.actor,
      RtdbPaths.incident911(incidentId),
    );
    if (!inc) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Incident not found.');
    this.assertIncidentEligibility(inc);

    const ts = this.now();
    const statusMap: Partial<Record<CadWorkflowAction, IncidentStatus>> = {
      acknowledge: 'acknowledged',
      accept: 'accepted',
      en_route: 'en_route',
      on_scene: 'on_scene',
      resolve: 'resolved',
      close: 'closed',
    };

    const nextStatus = statusMap[action] ?? inc.status;
    const next: CadIncidentRecord = {
      ...inc,
      status: nextStatus,
      assignedUnitUid: action === 'accept' ? this.uid : inc.assignedUnitUid,
      assignedUnitName: action === 'accept' ? this.username : inc.assignedUnitName,
      assistanceRequested:
        action === 'request_assistance'
          ? true
          : action === 'resolve' || action === 'close'
            ? false
            : inc.assistanceRequested,
      updatedAt: ts,
      auditTrail: [
        ...inc.auditTrail,
        {
          action,
          actorUsername: this.username,
          timestamp: ts,
          detail: `Transitioned via ${action} (status: ${nextStatus})`,
        },
      ],
    };

    await this.store.set(this.actor, RtdbPaths.incident911(incidentId), next);
    return next;
  }

  async attachPrivateNote(incidentId: string, body: string): Promise<CadIncidentRecord> {
    this.assertPoliceOrFire();
    const trimmed = body.trim();
    if (!trimmed) throw new ProtocolError(ErrorCode.E_SCHEMA, 'Note body cannot be empty.');
    const inc = await this.store.get<CadIncidentRecord>(
      this.actor,
      RtdbPaths.incident911(incidentId),
    );
    if (!inc) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Incident not found.');
    this.assertIncidentEligibility(inc);

    const ts = this.now();
    const next: CadIncidentRecord = {
      ...inc,
      updatedAt: ts,
      privateNotes: [
        ...inc.privateNotes,
        {
          id: `pnote-${ts}-${randomBytes(2).toString('hex')}`,
          authorUsername: this.username,
          body: trimmed.slice(0, 1000),
          createdAt: ts,
        },
      ],
      auditTrail: [
        ...inc.auditTrail,
        {
          action: 'private_note',
          actorUsername: this.username,
          timestamp: ts,
          detail: 'Attached private responder RP note',
        },
      ],
    };
    await this.store.set(this.actor, RtdbPaths.incident911(incidentId), next);
    return next;
  }

  async addIncidentMessage(incidentId: string, body: string): Promise<CadIncidentRecord> {
    this.assertPoliceOrFire();
    const trimmed = body.trim();
    if (!trimmed) throw new ProtocolError(ErrorCode.E_SCHEMA, 'Message body cannot be empty.');
    const inc = await this.store.get<CadIncidentRecord>(
      this.actor,
      RtdbPaths.incident911(incidentId),
    );
    if (!inc) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Incident not found.');
    this.assertIncidentEligibility(inc);

    const ts = this.now();
    const msg: CadMessage = {
      msgId: `cm-${ts}-${randomBytes(3).toString('hex')}`,
      senderUid: this.uid,
      senderUsername: this.username,
      body: trimmed.slice(0, 1500),
      createdAt: ts,
    };
    await this.store.set(this.actor, RtdbPaths.incident911Message(incidentId, msg.msgId), msg);
    const updated = await this.store.get<CadIncidentRecord>(
      this.actor,
      RtdbPaths.incident911(incidentId),
    );
    return {
      ...(updated ?? inc),
      messages: [...inc.messages, msg],
    };
  }

  setMapDestination(pin: { u: number; v: number; label: string } | null): void {
    this.assertPoliceOrFire();
    this.activeMapDestination = pin;
  }

  // Records & BOLO Module (Police/Sheriff ONLY)
  async createRecord(input: {
    kind: RecordKind;
    title: string;
    subject: string;
    details: string;
  }): Promise<TabletRecord> {
    this.assertPoliceOnly();
    const ts = this.now();
    const recordId = `rec-${ts}-${randomBytes(3).toString('hex')}`;
    const validated = MdtRecordSchema.parse({
      recordId,
      kind: input.kind,
      title: input.title.trim(),
      subject: input.subject.trim(),
      details: input.details.trim(),
      active: true,
      createdByUid: this.uid,
      createdByUsername: this.username,
      createdAt: ts,
      updatedAt: ts,
      editHistory: [],
    });
    const rec: TabletRecord = { ...validated, archived: false };
    await this.store.set(this.actor, RtdbPaths.policeRecord(recordId), rec);
    this.recordIds.add(recordId);
    return rec;
  }

  async updateRecord(
    recordId: string,
    patch: { title?: string; subject?: string; details?: string; active?: boolean },
    editSummary: string,
  ): Promise<TabletRecord> {
    this.assertPoliceOnly();
    const existing = await this.store.get<TabletRecord>(this.actor, RtdbPaths.policeRecord(recordId));
    if (!existing) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Record not found.');

    const ts = this.now();
    const updated: TabletRecord = {
      ...existing,
      title: patch.title !== undefined ? patch.title.trim() : existing.title,
      subject: patch.subject !== undefined ? patch.subject.trim() : existing.subject,
      details: patch.details !== undefined ? patch.details.trim() : existing.details,
      active: patch.active !== undefined ? patch.active : existing.active,
      updatedAt: ts,
      editHistory: [
        ...existing.editHistory,
        {
          editedByUsername: this.username,
          editedAt: ts,
          summary: editSummary.trim() || 'Updated record fields',
        },
      ],
    };
    await this.store.set(this.actor, RtdbPaths.policeRecord(recordId), updated);
    return updated;
  }

  async archiveRecord(recordId: string, archived: boolean): Promise<TabletRecord> {
    this.assertPoliceOnly();
    const existing = await this.store.get<TabletRecord>(this.actor, RtdbPaths.policeRecord(recordId));
    if (!existing) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Record not found.');
    const ts = this.now();
    const updated: TabletRecord = {
      ...existing,
      archived,
      active: !archived,
      updatedAt: ts,
      editHistory: [
        ...existing.editHistory,
        {
          editedByUsername: this.username,
          editedAt: ts,
          summary: archived ? 'Archived record' : 'Restored record from archive',
        },
      ],
    };
    await this.store.set(this.actor, RtdbPaths.policeRecord(recordId), updated);
    return updated;
  }

  async deleteRecord(recordId: string): Promise<void> {
    this.assertPoliceOnly();
    await this.store.remove(this.actor, RtdbPaths.policeRecord(recordId));
    this.recordIds.delete(recordId);
  }

  async listRecords(): Promise<TabletRecord[]> {
    this.assertPoliceOnly();
    const keys = await this.store.listKeys(this.actor, 'police/records');
    const allIds = new Set([...keys, ...this.recordIds]);
    const out: TabletRecord[] = [];
    for (const id of allIds) {
      const rec = await this.store.get<TabletRecord>(this.actor, RtdbPaths.policeRecord(id));
      if (rec) out.push(rec);
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  // Officer Tools & Honest Virtual Commands
  addShiftNote(text: string): void {
    this.assertPoliceOrFire();
    const trimmed = text.trim();
    if (!trimmed) return;
    this.localState.shiftNotes.unshift(`[${this.username}] ${trimmed}`);
    if (this.localState.shiftNotes.length > 50) this.localState.shiftNotes.pop();
    this.persistLocal();
  }

  sendQuickDm(toUsername: string, body: string): void {
    this.assertPoliceOrFire();
    if (!toUsername.trim() || !body.trim()) return;
    this.localState.quickDms.unshift({
      id: `qdm-${this.now()}-${randomBytes(2).toString('hex')}`,
      fromUsername: this.username,
      toUsername: toUsername.trim(),
      body: body.trim(),
      createdAt: this.now(),
    });
    this.persistLocal();
  }

  async submitCommandRequest(rawCommand: string): Promise<CommandReceipt> {
    this.assertPoliceOnly();
    if (!can(this.role, 'mdt.command.execute')) {
      throw new ProtocolError(ErrorCode.E_FORBIDDEN, 'Role cannot execute server commands.');
    }
    if (this.hostStatus.status !== 'live') {
      throw new ProtocolError(
        ErrorCode.E_HOST_OFFLINE,
        'LibertyConnect-Host.exe must be open to relay official ER:LC commands.',
      );
    }
    if (/[\r\n\0]/.test(rawCommand)) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Commands must be single-line.');
    }
    const normalized = rawCommand.trim();
    if (!normalized || normalized.length > 256) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Command must be 1..256 characters.');
    }
    const allowed = DEFAULT_COMMAND_PREFIXES.some((p) =>
      normalized.toLowerCase().startsWith(p.toLowerCase()),
    );
    if (!allowed) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        `Command prefix not allowed (${DEFAULT_COMMAND_PREFIXES.join(', ')}).`,
      );
    }

    const ts = this.now();
    const receiptId = `tcmd-${ts}-${randomBytes(3).toString('hex')}`;
    await this.store.set(this.actor, RtdbPaths.requestItem(this.uid, receiptId), {
      kind: 'erlc_command',
      command: normalized,
      requestedAt: ts,
    });

    const receipt: CommandReceipt = {
      receiptId,
      command: normalized,
      requestedByUid: this.uid,
      requestedByUsername: this.username,
      requestedAt: ts,
      apiAccepted: true,
      observedInCommandLog: false,
      inGameVisibleEffectVerified: false,
      erlcErrorCode: null,
      statusDetail:
        'API Accepted — awaiting Host commandLog observation; in-game effect unverified until confirmed.',
    };
    this.commandReceipts.unshift(receipt);
    return receipt;
  }

  markCommandObservedInLog(receiptId: string): CommandReceipt {
    this.assertPoliceOnly();
    const idx = this.commandReceipts.findIndex((r) => r.receiptId === receiptId);
    if (idx < 0) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Command receipt not found.');
    const cur = this.commandReceipts[idx]!;
    const next: CommandReceipt = {
      ...cur,
      observedInCommandLog: true,
      inGameVisibleEffectVerified: false,
      statusDetail:
        'Observed in ER:LC commandLog — in-game visible effect remains unverified until confirmed manually.',
    };
    this.commandReceipts[idx] = next;
    return next;
  }

  confirmCommandEffectManually(receiptId: string): CommandReceipt {
    this.assertPoliceOnly();
    const idx = this.commandReceipts.findIndex((r) => r.receiptId === receiptId);
    if (idx < 0) throw new ProtocolError(ErrorCode.E_NOT_FOUND, 'Command receipt not found.');
    const cur = this.commandReceipts[idx]!;
    const next: CommandReceipt = {
      ...cur,
      inGameVisibleEffectVerified: true,
      statusDetail: 'In-game visible effect confirmed manually by responder.',
    };
    this.commandReceipts[idx] = next;
    return next;
  }

  async getSnapshot(): Promise<TabletSnapshotView> {
    if (!this.signedIn || this.role === 'civilian') {
      return {
        uid: this.uid,
        username: this.username,
        role: 'civilian',
        agency: 'civilian',
        callsign: null,
        signedIn: this.signedIn,
        accessDenied: true,
        denialReason: this.signedIn
          ? 'Authorized Responders Only — Access Denied'
          : 'Sign in with your responder credentials to unlock MDT.',
        theme: this.localState.theme,
        unitStatus: 'Off Duty',
        hostStatus: { ...this.hostStatus },
        calibration: { ...this.calibration },
        activeMapDestination: null,
        incidents: [],
        records: [],
        unitRoster: [],
        livePlayers: [],
        commandReceipts: [],
        shiftNotes: [],
        quickDms: [],
        reportTemplates: REPORT_TEMPLATES,
        vaultStatus: this.vault.getStatus(),
        firebaseConnected: this.firebaseConnected,
      };
    }

    const incidents: CadIncidentRecord[] = [];
    for (const id of this.incidentIds) {
      try {
        const inc = await this.store.get<CadIncidentRecord>(
          this.actor,
          RtdbPaths.incident911(id),
        );
        if (inc) {
          // Normalize messages object if RTDB/InMemoryStateStore stored keyed messages
          const rawMsgs = inc.messages as unknown;
          const normalizedMsgs: CadMessage[] = Array.isArray(rawMsgs)
            ? rawMsgs
            : rawMsgs && typeof rawMsgs === 'object'
              ? Object.values(rawMsgs as Record<string, CadMessage>)
              : [];
          incidents.push({ ...inc, messages: normalizedMsgs });
        }
      } catch {
        // Store rules denied ineligible incident
      }
    }
    incidents.sort((a, b) => b.updatedAt - a.updatedAt);

    let records: TabletRecord[] = [];
    if (this.role === 'police') {
      try {
        records = await this.listRecords();
      } catch {
        records = [];
      }
    }

    const unitRoster: UnitRosterEntry[] = [];
    const unitRoot = this.role === 'police' ? 'police/units' : 'fire_ems/units';
    try {
      const unitKeys = await this.store.listKeys(this.actor, unitRoot);
      for (const uid of unitKeys) {
        const entry = await this.store.get<UnitRosterEntry>(this.actor, `${unitRoot}/${uid}`);
        if (entry) unitRoster.push(entry);
      }
    } catch {
      // Ignore empty roster
    }
    if (!unitRoster.some((u) => u.uid === this.uid)) {
      unitRoster.unshift({
        uid: this.uid,
        username: this.username,
        role: this.role,
        status: this.localState.unitStatus,
        companionOnly: true,
        updatedAt: this.now(),
      });
    }

    return {
      uid: this.uid,
      username: this.username,
      role: this.role,
      agency: this.agency,
      callsign: this.callsign,
      signedIn: this.signedIn,
      accessDenied: false,
      denialReason: null,
      theme: this.localState.theme,
      unitStatus: this.localState.unitStatus,
      hostStatus: { ...this.hostStatus },
      calibration: { ...this.calibration },
      activeMapDestination: this.activeMapDestination,
      incidents,
      records,
      unitRoster,
      livePlayers: [...this.livePlayers],
      commandReceipts: this.role === 'police' ? [...this.commandReceipts] : [],
      shiftNotes: [...this.localState.shiftNotes],
      quickDms: [...this.localState.quickDms],
      reportTemplates: REPORT_TEMPLATES,
      vaultStatus: this.vault.getStatus(),
      firebaseConnected: this.firebaseConnected,
    };
  }
}
