import {
  ErrorCode,
  ProtocolError,
  mapErlcTeamToRole,
  type PlayerTelemetryDto,
} from '@liberty-connect/protocol';
import { ERLC_API_V2_BASE_URL } from './hostOnlySentinel.js';

export type ErlcV2Include =
  | 'players'
  | 'staff'
  | 'vehicles'
  | 'emergencyCalls'
  | 'commandLogs';

export interface SanitizedCommandLogEntry {
  player: string;
  command: string;
  timestamp: number;
}

export interface SanitizedEmergencyCall {
  id: string;
  caller: string;
  description: string;
  postal: string | null;
}

export interface SanitizedServerSnapshot {
  serverName: string;
  currentPlayers: number;
  maxPlayers: number;
  players: PlayerTelemetryDto[];
  commandLogs: SanitizedCommandLogEntry[];
  emergencyCalls: SanitizedEmergencyCall[];
  fetchedAt: number;
}

export interface ErlcClientTelemetry {
  lastSyncAt: number | null;
  lastHttpStatus: number | null;
  lastErrorCode: number | null;
  rateLimitBackoffUntil: number | null;
  consecutiveErrors: number;
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asString(val: unknown): string | null {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

function asFiniteNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseUsername(rawPlayer: unknown): string | null {
  const s = asString(rawPlayer);
  if (!s) return null;
  // ER:LC player strings can be "Username:123456" or "Username"
  const colonIdx = s.indexOf(':');
  return colonIdx > 0 ? s.slice(0, colonIdx).trim() : s;
}

function extractPlayersArray(root: Record<string, unknown>): unknown[] {
  const direct = root.players ?? root.Players;
  if (Array.isArray(direct)) return direct;
  const serverObj = asRecord(root.server ?? root.Server);
  if (serverObj) {
    const nested = serverObj.players ?? serverObj.Players;
    if (Array.isArray(nested)) return nested;
  }
  return [];
}

function extractArray(root: Record<string, unknown>, ...keys: string[]): unknown[] {
  for (const key of keys) {
    if (Array.isArray(root[key])) return root[key] as unknown[];
  }
  const serverObj = asRecord(root.server ?? root.Server);
  if (serverObj) {
    for (const key of keys) {
      if (Array.isArray(serverObj[key])) return serverObj[key] as unknown[];
    }
  }
  return [];
}

/**
 * Strict allowlist sanitizer for ER:LC API v2 responses.
 * Drops JoinKey, OwnerId, CoOwnerIds, Server-Key, and all non-allowlisted fields.
 * Preserves full unclamped LocationX / LocationZ world coordinates.
 */
export function sanitizeErlcV2Response(raw: unknown, fetchedAt: number): SanitizedServerSnapshot {
  const root = asRecord(raw) ?? {};
  const serverObj = asRecord(root.server ?? root.Server) ?? root;

  const serverName =
    asString(serverObj.Name ?? serverObj.name) ?? 'ER:LC Private Server';
  const currentPlayersRaw =
    asFiniteNumber(serverObj.CurrentPlayers ?? serverObj.currentPlayers);
  const maxPlayers =
    asFiniteNumber(serverObj.MaxPlayers ?? serverObj.maxPlayers) ?? 40;

  const players: PlayerTelemetryDto[] = [];
  for (const item of extractPlayersArray(root)) {
    const rec = asRecord(item);
    if (!rec) continue;
    const username = parseUsername(rec.Player ?? rec.player ?? rec.Username ?? rec.username);
    if (!username) continue;

    const team = asString(rec.Team ?? rec.team);
    const loc = asRecord(rec.Location ?? rec.location) ?? rec;
    const x = asFiniteNumber(loc.LocationX ?? loc.locationX ?? loc.X ?? loc.x) ?? 0;
    const z = asFiniteNumber(loc.LocationZ ?? loc.locationZ ?? loc.Z ?? loc.z) ?? 0;
    const street = asString(loc.StreetName ?? loc.streetName ?? loc.Street ?? loc.street);
    const postalRaw = loc.PostalCode ?? loc.postalCode ?? loc.Postal ?? loc.postal;
    const postal =
      typeof postalRaw === 'number' && Number.isFinite(postalRaw)
        ? String(postalRaw)
        : asString(postalRaw);

    players.push({
      username,
      team,
      role: mapErlcTeamToRole(team),
      x,
      z,
      street,
      postal,
      updatedAt: fetchedAt,
    });
  }

  const commandLogs: SanitizedCommandLogEntry[] = [];
  for (const item of extractArray(root, 'commandLogs', 'CommandLogs')) {
    const rec = asRecord(item);
    if (!rec) continue;
    const player = parseUsername(rec.Player ?? rec.player) ?? 'Unknown';
    const command = asString(rec.Command ?? rec.command);
    if (!command) continue;
    const rawTs = asFiniteNumber(rec.Timestamp ?? rec.timestamp) ?? Math.floor(fetchedAt / 1000);
    const timestamp = rawTs < 10_000_000_000 ? rawTs * 1000 : rawTs;
    commandLogs.push({ player, command, timestamp });
  }

  const emergencyCalls: SanitizedEmergencyCall[] = [];
  for (const item of extractArray(root, 'emergencyCalls', 'EmergencyCalls')) {
    const rec = asRecord(item);
    if (!rec) continue;
    const caller = parseUsername(rec.Caller ?? rec.caller) ?? 'Unknown';
    const description = asString(rec.Description ?? rec.description ?? rec.Message ?? rec.message);
    if (!description) continue;
    const id = asString(rec.Id ?? rec.id) ?? `${caller}-${emergencyCalls.length}`;
    const postalRaw = rec.Postal ?? rec.postal ?? rec.PostalCode ?? rec.postalCode;
    const postal =
      typeof postalRaw === 'number' && Number.isFinite(postalRaw)
        ? String(postalRaw)
        : asString(postalRaw);
    emergencyCalls.push({ id, caller, description, postal });
  }

  return {
    serverName,
    currentPlayers: currentPlayersRaw ?? players.length,
    maxPlayers,
    players,
    commandLogs,
    emergencyCalls,
    fetchedAt,
  };
}

function parseRetryAfterMs(headerVal: string | null, nowMs: number): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - nowMs);
  }
  return null;
}

export interface ErlcClientOptions {
  baseUrl?: string;
  getServerKey: () => string | null;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  now?: () => number;
  maxGetRetries?: number;
  baseBackoffMs?: number;
}

export class ErlcApiV2Client {
  private readonly baseUrl: string;
  private readonly getServerKey: () => string | null;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly maxGetRetries: number;
  private readonly baseBackoffMs: number;
  private telemetry: ErlcClientTelemetry = {
    lastSyncAt: null,
    lastHttpStatus: null,
    lastErrorCode: null,
    rateLimitBackoffUntil: null,
    consecutiveErrors: 0,
  };

  constructor(options: ErlcClientOptions) {
    this.baseUrl = (options.baseUrl ?? ERLC_API_V2_BASE_URL).replace(/\/+$/, '');
    this.getServerKey = options.getServerKey;
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = options.now ?? (() => Date.now());
    this.maxGetRetries = options.maxGetRetries ?? 3;
    this.baseBackoffMs = options.baseBackoffMs ?? 500;
  }

  getTelemetry(): ErlcClientTelemetry {
    return { ...this.telemetry };
  }

  private requireKey(): string {
    const key = this.getServerKey();
    if (!key) {
      throw new ProtocolError(ErrorCode.E_AUTH, 'ER:LC Server-Key is not configured on Host.');
    }
    return key;
  }

  /**
   * Polls consolidated GET /v2/server with include query params.
   * Exponential backoff + Retry-After handling applied strictly to GET requests.
   */
  async getServerSnapshot(
    includes: readonly ErlcV2Include[] = [
      'players',
      'staff',
      'vehicles',
      'emergencyCalls',
      'commandLogs',
    ],
  ): Promise<SanitizedServerSnapshot> {
    const serverKey = this.requireKey();
    const query = includes.length > 0 ? `?include=${includes.join(',')}` : '';
    const url = `${this.baseUrl}/server${query}`;

    let attempt = 0;
    while (true) {
      try {
        const res = await this.fetchFn(url, {
          method: 'GET',
          headers: {
            'Server-Key': serverKey,
            Accept: 'application/json',
          },
        });

        this.telemetry.lastHttpStatus = res.status;

        if (res.status === 429 || res.status >= 500) {
          if (attempt >= this.maxGetRetries) {
            this.telemetry.consecutiveErrors += 1;
            throw new ProtocolError(
              res.status === 429 ? ErrorCode.E_RATE_LIMITED : ErrorCode.E_HOST_OFFLINE,
              `ER:LC API GET /v2/server failed after retries with HTTP ${res.status}.`,
              { status: res.status },
            );
          }
          const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'), this.now());
          const expMs = this.baseBackoffMs * Math.pow(2, attempt);
          const delayMs = Math.min(30_000, Math.max(retryAfterMs ?? 0, expMs));
          this.telemetry.rateLimitBackoffUntil = this.now() + delayMs;
          attempt += 1;
          await this.sleepFn(delayMs);
          continue;
        }

        if (!res.ok) {
          const errPayload = (await res.json().catch(() => null)) as { code?: number } | null;
          this.telemetry.lastErrorCode = errPayload?.code ?? null;
          this.telemetry.consecutiveErrors += 1;
          if (errPayload?.code === 4000) {
            throw new ProtocolError(
              ErrorCode.E_ERLC_TRUSTED_IP_4000,
              'ER:LC Error 4000: Trusted IP / Remote Server Management is disabled or Host IP is not authorized.',
              { erlcErrorCode: 4000 },
            );
          }
          throw new ProtocolError(
            ErrorCode.E_AUTH,
            `ER:LC API GET /v2/server rejected request with HTTP ${res.status}.`,
            { status: res.status, erlcErrorCode: errPayload?.code ?? null },
          );
        }

        const json = (await res.json()) as unknown;
        const fetchedAt = this.now();
        this.telemetry.lastSyncAt = fetchedAt;
        this.telemetry.lastErrorCode = null;
        this.telemetry.rateLimitBackoffUntil = null;
        this.telemetry.consecutiveErrors = 0;

        return sanitizeErlcV2Response(json, fetchedAt);
      } catch (err) {
        if (err instanceof ProtocolError) {
          throw err;
        }
        if (attempt >= this.maxGetRetries) {
          this.telemetry.consecutiveErrors += 1;
          throw new ProtocolError(
            ErrorCode.E_HOST_OFFLINE,
            'ER:LC API GET /v2/server network request failed.',
          );
        }
        const delayMs = Math.min(30_000, this.baseBackoffMs * Math.pow(2, attempt));
        attempt += 1;
        await this.sleepFn(delayMs);
      }
    }
  }

  /**
   * Executes POST /v2/server/command ONCE.
   * NEVER auto-retries on timeout, network error, 429, or 5xx to prevent duplicate execution.
   */
  async postServerCommand(command: string): Promise<{ httpStatus: number }> {
    const serverKey = this.requireKey();
    const url = `${this.baseUrl}/server/command`;

    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Server-Key': serverKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ command }),
      });
    } catch {
      throw new ProtocolError(
        ErrorCode.E_HOST_OFFLINE,
        'ER:LC command POST failed (not retried to prevent duplicate execution).',
      );
    }

    this.telemetry.lastHttpStatus = res.status;

    if (!res.ok) {
      const errPayload = (await res.json().catch(() => null)) as {
        code?: number;
        message?: string;
      } | null;
      this.telemetry.lastErrorCode = errPayload?.code ?? null;

      if (errPayload?.code === 4000) {
        throw new ProtocolError(
          ErrorCode.E_ERLC_TRUSTED_IP_4000,
          'ER:LC Error 4000: Trusted IP / Remote Server Management is disabled or Host IP is not authorized in ER:LC Server Settings.',
          { erlcErrorCode: 4000, status: res.status },
        );
      }

      throw new ProtocolError(
        res.status === 429 ? ErrorCode.E_RATE_LIMITED : ErrorCode.E_FORBIDDEN,
        `ER:LC command POST failed with HTTP ${res.status} (not retried).`,
        { status: res.status, erlcErrorCode: errPayload?.code ?? null },
      );
    }

    this.telemetry.lastErrorCode = null;
    return { httpStatus: res.status };
  }
}
