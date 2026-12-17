import { z } from 'zod';
import { ErrorCode, ProtocolError } from '@liberty-connect/protocol';

export const PhonePreferencesSchema = z.object({
  theme: z.enum(['dark', 'light']),
  textScale: z.enum(['small', 'default', 'large', 'xl']),
  wallpaperId: z.string().min(1).max(64),
  focusMode: z.boolean(),
  silentMode: z.boolean(),
  shortcuts: z.object({
    home: z.string().min(1).max(32),
    lock: z.string().min(1).max(32),
    notifications: z.string().min(1).max(32),
    maps: z.string().min(1).max(32),
    emergency911: z.string().min(1).max(32),
  }),
});

export const HomeFolderSchema = z.object({
  folderId: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(32),
  appIds: z.array(z.string().min(1).max(48)),
});

export const HomeLayoutSchema = z.object({
  appOrder: z.array(z.string().min(1).max(48)),
  dock: z.array(z.string().min(1).max(48)).max(5),
  folders: z.array(HomeFolderSchema),
});

export const ContactEntrySchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(64),
  username: z.string().trim().min(1).max(32),
  roleLabel: z.string().max(32).default('Peer'),
  phoneTag: z.string().max(32).default(''),
  notes: z.string().max(240).default(''),
});

export const NoteEntrySchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(120),
  body: z.string().max(8000),
  updatedAt: z.number().int().positive(),
});

export const CalendarEventSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(120),
  dateIso: z.string().min(4).max(32),
  notes: z.string().max(500).default(''),
});

export const ReminderItemSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(120),
  dueAt: z.number().int().positive(),
  completed: z.boolean(),
});

export const SafeMediaIndexEntrySchema = z.object({
  mediaId: z.string().min(1).max(128),
  label: z.string().max(120),
  favorite: z.boolean(),
  rotationDeg: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  trashedAt: z.number().int().positive().nullable(),
});

export const PhoneSafeBackupSchema = z.object({
  backupVersion: z.literal(1),
  exportedAt: z.number().int().positive(),
  preferences: PhonePreferencesSchema,
  homeLayout: HomeLayoutSchema,
  contacts: z.array(ContactEntrySchema),
  notes: z.array(NoteEntrySchema),
  calendarEvents: z.array(CalendarEventSchema),
  reminders: z.array(ReminderItemSchema),
  mediaIndex: z.array(SafeMediaIndexEntrySchema),
});
export type PhoneSafeBackup = z.infer<typeof PhoneSafeBackupSchema>;

const FORBIDDEN_BACKUP_KEYS = new Set([
  'pin',
  'pinhash',
  'pinsalt',
  'pairingtoken',
  'sessiontoken',
  'firebaseconfig',
  'firebaseauth',
  'serverkey',
  'credentials',
  'secret',
  'token',
  'vault',
  'apikey',
  'password',
]);

function containsForbiddenKey(node: unknown): string | null {
  if (node === null || node === undefined || typeof node !== 'object') {
    return null;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = containsForbiddenKey(item);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (FORBIDDEN_BACKUP_KEYS.has(k.toLowerCase())) {
      return k;
    }
    const hit = containsForbiddenKey(v);
    if (hit) return hit;
  }
  return null;
}

/**
 * Builds an allowlisted safe backup strictly excluding PIN hashes, pairing tokens,
 * Firebase credentials, and any Host secrets.
 */
export function buildSafeBackup(input: {
  exportedAt?: number;
  preferences: z.infer<typeof PhonePreferencesSchema>;
  homeLayout: z.infer<typeof HomeLayoutSchema>;
  contacts: z.infer<typeof ContactEntrySchema>[];
  notes: z.infer<typeof NoteEntrySchema>[];
  calendarEvents: z.infer<typeof CalendarEventSchema>[];
  reminders: z.infer<typeof ReminderItemSchema>[];
  mediaIndex: z.infer<typeof SafeMediaIndexEntrySchema>[];
}): PhoneSafeBackup {
  return PhoneSafeBackupSchema.parse({
    backupVersion: 1,
    exportedAt: input.exportedAt ?? Date.now(),
    preferences: input.preferences,
    homeLayout: input.homeLayout,
    contacts: input.contacts,
    notes: input.notes,
    calendarEvents: input.calendarEvents,
    reminders: input.reminders,
    mediaIndex: input.mediaIndex,
  });
}

export function parseSafeBackup(jsonText: string): PhoneSafeBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new ProtocolError(ErrorCode.E_SCHEMA, 'Malformed backup JSON.');
  }
  const forbidden = containsForbiddenKey(raw);
  if (forbidden) {
    throw new ProtocolError(
      ErrorCode.E_FORBIDDEN,
      `Backup file contains forbidden secret field "${forbidden}".`,
    );
  }
  const parsed = PhoneSafeBackupSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProtocolError(ErrorCode.E_SCHEMA, 'Backup file failed schema validation.', {
      issues: parsed.error.issues,
    });
  }
  return parsed.data;
}
