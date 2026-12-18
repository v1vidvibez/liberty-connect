import { z } from 'zod';
import { ErrorCode, ProtocolError } from './errors.js';
import { AgencyTypeSchema, ClientAssignableRoleSchema } from './roles.js';

export const PROTOCOL_VERSION = 1 as const;
export const MAX_CONTROL_FRAME_BYTES = 64 * 1024;
export const MEDIA_RELAY_MAX_BYTES = 512 * 1024;
export const MEDIA_RELAY_CHUNK_BYTES = 64 * 1024;
export const MEDIA_RELAY_DEFAULT_TTL_MS = 2 * 60 * 1000;
export const MEDIA_RELAY_MAX_TTL_MS = 5 * 60 * 1000;
export const INVITE_MAX_ATTEMPTS = 5 as const;

export const EnvelopeSchema = z.object({
  v: z.literal(PROTOCOL_VERSION),
  id: z.string().min(1).max(128),
  type: z.string().min(1).max(64),
  ts: z.number().int().positive(),
  nonce: z.string().min(16).max(128),
  uid: z.string().min(1).max(128).optional(),
  payload: z.unknown(),
});
export type Envelope = z.infer<typeof EnvelopeSchema>;

export function parseEnvelope(raw: string | Uint8Array, maxBytes: number = MAX_CONTROL_FRAME_BYTES): Envelope {
  const byteLength =
    typeof raw === 'string' ? new TextEncoder().encode(raw).byteLength : raw.byteLength;
  if (byteLength > maxBytes) {
    throw new ProtocolError(
      ErrorCode.E_TOO_LARGE,
      `Control frame exceeds maximum size of ${maxBytes} bytes.`,
      { byteLength, maxBytes },
    );
  }
  let parsedJson: unknown;
  try {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    parsedJson = JSON.parse(text);
  } catch {
    throw new ProtocolError(ErrorCode.E_SCHEMA, 'Malformed JSON envelope.');
  }

  const result = EnvelopeSchema.safeParse(parsedJson);
  if (!result.success) {
    throw new ProtocolError(ErrorCode.E_SCHEMA, 'Invalid protocol envelope.', {
      issues: result.error.issues,
    });
  }
  return result.data;
}

export const PairRedeemSchema = z.object({
  code: z.string().trim().min(6).max(32),
  username: z.string().trim().min(2).max(32),
  deviceName: z.string().trim().min(1).max(64),
  deviceType: z.enum(['phone', 'tablet']),
  devicePubNonce: z.string().min(16).max(128),
});
export type PairRedeem = z.infer<typeof PairRedeemSchema>;

export const InviteRecordSchema = z.object({
  inviteId: z.string().min(1).max(128),
  codeHash: z.string().min(32).max(128),
  username: z.string().trim().min(2).max(32),
  deviceType: z.enum(['phone', 'tablet', 'any']).default('any'),
  createdAt: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
  singleUse: z.literal(true),
  usedAt: z.number().int().positive().nullable(),
  failedAttempts: z.number().int().min(0),
  maxAttempts: z.number().int().min(1).default(INVITE_MAX_ATTEMPTS),
  locked: z.boolean(),
});
export type InviteRecord = z.infer<typeof InviteRecordSchema>;

export const HOST_STANDBY_BANNER = 'ER:LC Live Feed: Standby (Host closed)' as const;
export const HOST_LIVE_BANNER = 'ER:LC Live Feed: Live' as const;

export const HostBridgeStatusSchema = z.object({
  status: z.enum(['live', 'standby', 'offline', 'standalone']),
  bannerText: z.string().min(1).max(200),
  lastHeartbeatAt: z.number().int().nonnegative().nullable().optional(),
  lastSyncAt: z.number().int().nonnegative().nullable(),
  erlcErrorCode: z.number().int().nullable().optional(),
});
export type HostBridgeStatus = z.infer<typeof HostBridgeStatusSchema>;

export const PlayerTelemetryDtoSchema = z.object({
  username: z.string().min(1).max(32),
  team: z.string().min(1).max(64).nullable(),
  role: ClientAssignableRoleSchema,
  x: z.number().finite(),
  z: z.number().finite(),
  street: z.string().max(128).nullable(),
  postal: z.string().max(32).nullable(),
  updatedAt: z.number().int().positive(),
});
export type PlayerTelemetryDto = z.infer<typeof PlayerTelemetryDtoSchema>;

export const CallStateSchema = z.enum(['idle', 'ringing', 'accepted', 'declined', 'ended']);
export type CallState = z.infer<typeof CallStateSchema>;

const ALLOWED_CALL_TRANSITIONS: Record<CallState, readonly CallState[]> = {
  idle: ['ringing'],
  ringing: ['accepted', 'declined', 'ended'],
  accepted: ['ended'],
  declined: ['ended', 'idle'],
  ended: ['idle'],
};

export function canTransitionCallState(from: CallState, to: CallState): boolean {
  return ALLOWED_CALL_TRANSITIONS[from].includes(to);
}

export const IncidentStatusSchema = z.enum([
  'open',
  'acknowledged',
  'accepted',
  'en_route',
  'on_scene',
  'resolved',
  'closed',
]);
export type IncidentStatus = z.infer<typeof IncidentStatusSchema>;

export const UnitStatusSchema = z.enum([
  'Available',
  'Busy',
  'En Route',
  'On Scene',
  'Transporting',
  'Report Writing',
  'Break',
  'Off Duty',
]);
export type UnitStatus = z.infer<typeof UnitStatusSchema>;

export const EmergencyServiceTargetSchema = z.enum(['police', 'fire_ems', 'both']);
export type EmergencyServiceTarget = z.infer<typeof EmergencyServiceTargetSchema>;

export const EmergencyIncidentSchema = z.object({
  incidentId: z.string().min(1).max(128),
  reporterUid: z.string().min(1).max(128),
  reporterUsername: z.string().min(1).max(32),
  targetService: EmergencyServiceTargetSchema,
  category: z.string().trim().min(1).max(64),
  description: z.string().trim().min(1).max(1500),
  pin: z
    .object({
      u: z.number().finite(),
      v: z.number().finite(),
      label: z.string().max(128).optional(),
    })
    .nullable()
    .optional(),
  status: IncidentStatusSchema,
  assignedUnitUid: z.string().min(1).max(128).nullable(),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
});
export type EmergencyIncident = z.infer<typeof EmergencyIncidentSchema>;

export const RecordKindSchema = z.enum([
  'person',
  'vehicle',
  'plate',
  'bolo',
  'warrant',
  'citation',
  'report',
  'note',
]);
export type RecordKind = z.infer<typeof RecordKindSchema>;

export const MdtRecordSchema = z.object({
  recordId: z.string().min(1).max(128),
  kind: RecordKindSchema,
  title: z.string().trim().min(1).max(160),
  subject: z.string().trim().min(1).max(128),
  details: z.string().trim().max(4000),
  active: z.boolean(),
  createdByUid: z.string().min(1).max(128),
  createdByUsername: z.string().min(1).max(32),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
  editHistory: z
    .array(
      z.object({
        editedByUsername: z.string().min(1).max(32),
        editedAt: z.number().int().positive(),
        summary: z.string().max(240),
      }),
    )
    .default([]),
});
export type MdtRecord = z.infer<typeof MdtRecordSchema>;

export const CommandReceiptSchema = z.object({
  receiptId: z.string().min(1).max(128),
  command: z.string().min(1).max(256),
  requestedByUid: z.string().min(1).max(128),
  requestedByUsername: z.string().min(1).max(32),
  requestedAt: z.number().int().positive(),
  apiAccepted: z.boolean(),
  observedInCommandLog: z.boolean(),
  inGameVisibleEffectVerified: z.boolean(),
  erlcErrorCode: z.number().int().nullable().optional(),
  statusDetail: z.string().max(300),
});
export type CommandReceipt = z.infer<typeof CommandReceiptSchema>;

export const MediaMimeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp']);
export type MediaMime = z.infer<typeof MediaMimeSchema>;

export const MediaRefSchema = z.object({
  mediaId: z.string().min(1).max(128),
  transferId: z.string().min(1).max(128),
  mime: MediaMimeSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  byteLength: z.number().int().positive().max(MEDIA_RELAY_MAX_BYTES),
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
});
export type MediaRef = z.infer<typeof MediaRefSchema>;

export const MediaRelayMetaSchema = z.object({
  transferId: z.string().min(1).max(128),
  senderUid: z.string().min(1).max(128),
  recipients: z.record(z.string(), z.literal(true)),
  isDirectMessage: z.boolean(),
  mime: MediaMimeSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  byteLength: z.number().int().positive().max(MEDIA_RELAY_MAX_BYTES),
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
  chunkCount: z.number().int().positive().max(16),
  createdAt: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
});
export type MediaRelayMeta = z.infer<typeof MediaRelayMetaSchema>;

export const MediaRelayPayloadSchema = z.object({
  meta: MediaRelayMetaSchema,
  chunks: z.record(z.string(), z.string().min(1)),
  acks: z.record(z.string(), z.number().int().positive()).default({}),
});
export type MediaRelayPayload = z.infer<typeof MediaRelayPayloadSchema>;

export const CustomAppPermissionSchema = z.enum(['storage.local', 'network.approved']);
export type CustomAppPermission = z.infer<typeof CustomAppPermissionSchema>;

export const CustomAppManifestSchema = z.object({
  appId: z.string().regex(/^[a-z0-9-]{3,40}$/),
  name: z.string().trim().min(2).max(48),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  description: z.string().trim().max(240),
  permissions: z.array(CustomAppPermissionSchema).max(4),
  approvedDomains: z.array(z.string().trim().min(3).max(128)).max(10).default([]),
  storageQuotaBytes: z.number().int().min(0).max(256 * 1024).default(64 * 1024),
  entryHtml: z.string().min(1).max(128 * 1024),
});
export type CustomAppManifest = z.infer<typeof CustomAppManifestSchema>;

export const WalletLedgerEntrySchema = z.object({
  txId: z.string().min(1).max(128),
  kind: z.enum(['grant', 'transfer']),
  fromUid: z.string().min(1).max(128),
  toUid: z.string().min(1).max(128),
  amount: z.number().int().positive().max(1_000_000),
  memo: z.string().trim().max(200).default(''),
  createdAt: z.number().int().positive(),
});
export type WalletLedgerEntry = z.infer<typeof WalletLedgerEntrySchema>;

export const PublishedCustomAppSchema = z.object({
  appId: z.string().regex(/^[a-z0-9-]{3,40}$/),
  name: z.string().trim().min(2).max(48),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  author: z.string().trim().min(1).max(48),
  description: z.string().trim().max(240),
  permissions: z.array(CustomAppPermissionSchema).max(4),
  approvedDomains: z.array(z.string().trim().min(3).max(128)).max(10),
  storageQuotaBytes: z.number().int().min(0).max(256 * 1024),
  htmlSource: z.string().min(1).max(128 * 1024),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  publishedAt: z.number().int().positive(),
  publishedBy: z.string().min(1).max(64),
});
export type PublishedCustomApp = z.infer<typeof PublishedCustomAppSchema>;

export const AccountStatusSchema = z.enum(['active', 'suspended']);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const ManagedAccountSchema = z.object({
  uid: z.string().min(1).max(128),
  username: z.string().trim().min(2).max(32),
  callsign: z.string().trim().max(32).default(''),
  badgeNumber: z.string().trim().max(24).default(''),
  agency: AgencyTypeSchema.default('civilian'),
  role: ClientAssignableRoleSchema.default('civilian'),
  walletBalance: z.number().int().min(0).max(1_000_000_000).default(0),
  status: AccountStatusSchema.default('active'),
  notes: z.string().trim().max(500).default(''),
  createdAt: z.number().int().positive(),
  updatedAt: z.number().int().positive(),
});
export type ManagedAccount = z.infer<typeof ManagedAccountSchema>;

export const ServerConfigSchema = z.object({
  serverName: z.string().trim().min(1).max(80),
  policeCanReadFireEms: z.boolean().default(false),
  approvedCustomAppDomains: z.array(z.string().trim().min(3).max(128)).max(50).default([]),
  allowedCommandPrefixes: z.array(z.string().min(1).max(32)).max(32).default([
    ':h ',
    ':m ',
    ':pm ',
    ':hint ',
    ':weather ',
    ':time ',
  ]),
  telemetryPollIntervalMs: z.number().int().min(2000).max(60_000).default(2500),
});
export type ServerConfig = z.infer<typeof ServerConfigSchema>;

export const SoftwareUpdateReleaseSchema = z.object({
  releaseId: z.string().trim().min(1).max(64),
  version: z.string().trim().min(1).max(32),
  buildNumber: z.string().trim().min(1).max(32),
  title: z.string().trim().min(1).max(80),
  releaseNotes: z.string().trim().max(2000).default(''),
  sizeLabel: z.string().trim().min(1).max(32).default('12.4 MB'),
  bundleUrl: z
    .string()
    .url()
    .refine((u) => u.startsWith('https://'), 'bundleUrl must use HTTPS.')
    .nullable()
    .optional(),
  bundleSha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/i, 'bundleSha256 must be a 64-char hex digest.')
    .nullable()
    .optional(),
  publishedBy: z.string().trim().min(1).max(64).default('Liberty Connect'),
  publishedAt: z.number().int().positive(),
  approvedByHostAt: z.number().int().positive().nullable().optional(),
});
export type SoftwareUpdateRelease = z.infer<typeof SoftwareUpdateReleaseSchema>;
