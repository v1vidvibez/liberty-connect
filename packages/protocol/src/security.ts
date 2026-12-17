import { ErrorCode, ProtocolError } from './errors.js';
import type { MediaMime } from './envelope.js';
import { INVITE_MAX_ATTEMPTS, MEDIA_RELAY_MAX_BYTES } from './envelope.js';

// ---------------------------------------------------------------------------
// Pure TS SHA-256 & Base64 helpers (zero node:* imports for renderer safety)
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: Uint8Array): string {
  const len = input.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input, 0);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15] ?? 0;
      const w2 = w[i - 2] ?? 0;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Replay Protection
// ---------------------------------------------------------------------------

export interface ReplayGuardOptions {
  clockSkewMs?: number;
  ttlMs?: number;
  maxEntriesPerSession?: number;
  now?: () => number;
}

export class NonceReplayGuard {
  private readonly clockSkewMs: number;
  private readonly ttlMs: number;
  private readonly maxEntriesPerSession: number;
  private readonly now: () => number;
  private readonly sessions = new Map<string, Map<string, number>>();

  constructor(options: ReplayGuardOptions = {}) {
    this.clockSkewMs = options.clockSkewMs ?? 30_000;
    this.ttlMs = options.ttlMs ?? 120_000;
    this.maxEntriesPerSession = options.maxEntriesPerSession ?? 512;
    this.now = options.now ?? (() => Date.now());
  }

  verifyAndConsume(sessionKey: string, nonce: string, timestampMs: number): void {
    const current = this.now();
    if (Math.abs(current - timestampMs) > this.clockSkewMs) {
      throw new ProtocolError(ErrorCode.E_REPLAY, 'Timestamp outside allowed replay window.', {
        timestampMs,
        current,
        clockSkewMs: this.clockSkewMs,
      });
    }
    if (!nonce || nonce.length < 16) {
      throw new ProtocolError(ErrorCode.E_REPLAY, 'Nonce missing or too short.');
    }

    let seen = this.sessions.get(sessionKey);
    if (!seen) {
      seen = new Map<string, number>();
      this.sessions.set(sessionKey, seen);
    }

    // Prune expired entries
    for (const [key, expiresAt] of seen.entries()) {
      if (expiresAt <= current) {
        seen.delete(key);
      }
    }

    if (seen.has(nonce)) {
      throw new ProtocolError(ErrorCode.E_REPLAY, 'Duplicate nonce detected (replay rejected).');
    }

    while (seen.size >= this.maxEntriesPerSession) {
      const oldestKey = seen.keys().next().value;
      if (oldestKey === undefined) break;
      seen.delete(oldestKey);
    }

    seen.set(nonce, current + this.ttlMs);
  }
}

// ---------------------------------------------------------------------------
// Rate Limiting & Invite Attempt Lockout
// ---------------------------------------------------------------------------

export interface TokenBucketOptions {
  capacity: number;
  refillPerSecond: number;
  now?: () => number;
}

interface BucketState {
  tokens: number;
  lastRefillMs: number;
}

export class TokenBucketRateLimiter {
  private readonly capacity: number;
  private readonly refillPerSecond: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, BucketState>();

  constructor(options: TokenBucketOptions) {
    this.capacity = options.capacity;
    this.refillPerSecond = options.refillPerSecond;
    this.now = options.now ?? (() => Date.now());
  }

  consume(key: string, cost: number = 1): boolean {
    const current = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: this.capacity, lastRefillMs: current };
      this.buckets.set(key, bucket);
    } else {
      const elapsedSec = Math.max(0, (current - bucket.lastRefillMs) / 1000);
      bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsedSec * this.refillPerSecond);
      bucket.lastRefillMs = current;
    }

    if (bucket.tokens < cost) {
      return false;
    }
    bucket.tokens -= cost;
    return true;
  }

  assertAllowed(key: string, cost: number = 1): void {
    if (!this.consume(key, cost)) {
      throw new ProtocolError(ErrorCode.E_RATE_LIMITED, 'Rate limit exceeded.', { key });
    }
  }
}

interface InviteAttemptState {
  failures: number;
  locked: boolean;
}

export class InviteAttemptTracker {
  private readonly maxAttempts: number;
  private readonly inviteStates = new Map<string, InviteAttemptState>();
  private readonly clientLimiter: TokenBucketRateLimiter;

  constructor(options: { maxAttempts?: number; now?: () => number } = {}) {
    this.maxAttempts = options.maxAttempts ?? INVITE_MAX_ATTEMPTS;
    this.clientLimiter = new TokenBucketRateLimiter({
      capacity: 5,
      refillPerSecond: 0.2,
      ...(options.now ? { now: options.now } : {}),
    });
  }

  checkClientRate(clientKey: string): void {
    this.clientLimiter.assertAllowed(clientKey, 1);
  }

  assertNotLocked(inviteId: string): void {
    const state = this.inviteStates.get(inviteId);
    if (state?.locked) {
      throw new ProtocolError(
        ErrorCode.E_INVITE_LOCKED,
        'Invite code has been invalidated after repeated failed attempts.',
      );
    }
  }

  recordFailure(inviteId: string): InviteAttemptState {
    const current = this.inviteStates.get(inviteId) ?? { failures: 0, locked: false };
    const nextFailures = current.failures + 1;
    const next: InviteAttemptState = {
      failures: nextFailures,
      locked: current.locked || nextFailures >= this.maxAttempts,
    };
    this.inviteStates.set(inviteId, next);
    return next;
  }

  clearInvite(inviteId: string): void {
    this.inviteStates.delete(inviteId);
  }
}

// ---------------------------------------------------------------------------
// Field-Key-Based Log Redaction (Never mutates protocol hashes/media chunks)
// ---------------------------------------------------------------------------

const SENSITIVE_FIELD_KEYS = new Set([
  'serverkey',
  'authorization',
  'joinkey',
  'token',
  'sessiontoken',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'pinhash',
  'pin',
  'ownerid',
  'apikey',
  'secret',
  'password',
  'credential',
  'credentials',
  'privatekey',
]);

const SAFE_PRESERVED_KEYS = new Set([
  'sha256',
  'signature',
  'sig',
  'id',
  'transferid',
  'mediaid',
  'chunkbase64',
  'database64',
  'nonce',
  'codehash',
  'invitehash',
]);

function normalizeFieldKey(key: string): string {
  return key.toLowerCase().replace(/[-_\s]/g, '');
}

export function sanitizeLogRecord<T>(value: T): T {
  const seen = new WeakSet<object>();

  function walk(node: unknown): unknown {
    if (node === null || node === undefined) {
      return node;
    }
    if (typeof node === 'string') {
      return redactLogMessage(node);
    }
    if (typeof node !== 'object') {
      return node;
    }
    if (node instanceof Uint8Array) {
      return `[Uint8Array(${node.byteLength})]`;
    }
    if (seen.has(node)) {
      return '[Circular]';
    }
    seen.add(node);

    if (Array.isArray(node)) {
      return node.map((item) => walk(item));
    }

    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const norm = normalizeFieldKey(k);
      if (SAFE_PRESERVED_KEYS.has(norm)) {
        out[k] = v;
      } else if (SENSITIVE_FIELD_KEYS.has(norm)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = walk(v);
      }
    }
    return out;
  }

  return walk(value) as T;
}

const HEADER_SECRET_RE = new RegExp(
  `\\b(${['Server', 'Key'].join('-')}|Authorization)\\s*[:=]\\s*[^\\s,;]+`,
  'gi',
);

export function redactLogMessage(message: string): string {
  return message
    .replace(HEADER_SECRET_RE, '$1: [REDACTED]')
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [REDACTED]')
    .replace(/\b(JoinKey|ServerKey|sessionToken|pinHash)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
}

// ---------------------------------------------------------------------------
// Binary Media Validation (Magic Bytes + Real Dimensions + Byte Cap)
// ---------------------------------------------------------------------------

export interface MediaValidationResult {
  mime: MediaMime;
  width: number;
  height: number;
  byteLength: number;
  sha256: string;
}

export interface MediaValidationOptions {
  maxBytes?: number;
  maxWidth?: number;
  maxHeight?: number;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i += 1) {
    s += String.fromCharCode(bytes[start + i] ?? 0);
  }
  return s;
}

function parsePngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) return null;
  }
  if (readAscii(bytes, 12, 4) !== 'IHDR') return null;
  const width = readUint32BE(bytes, 16);
  const height = readUint32BE(bytes, 20);
  return { width, height };
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) return null;
    const marker = bytes[offset] ?? 0;
    offset += 1;

    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) {
      break;
    }
    if (offset + 2 > bytes.length) return null;
    const segmentLen = readUint16BE(bytes, offset);
    if (segmentLen < 2 || offset + segmentLen > bytes.length) {
      return null;
    }

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof) {
      if (segmentLen < 7) return null;
      const height = readUint16BE(bytes, offset + 3);
      const width = readUint16BE(bytes, offset + 5);
      return { width, height };
    }

    offset += segmentLen;
  }
  return null;
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WEBP') {
    return null;
  }
  const chunk = readAscii(bytes, 12, 4);
  if (chunk === 'VP8 ') {
    if (bytes.length < 30) return null;
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
      return null;
    }
    const width = readUint16LE(bytes, 26) & 0x3fff;
    const height = readUint16LE(bytes, 28) & 0x3fff;
    return { width, height };
  }
  if (chunk === 'VP8L') {
    if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
    const b0 = bytes[21] ?? 0;
    const b1 = bytes[22] ?? 0;
    const b2 = bytes[23] ?? 0;
    const b3 = bytes[24] ?? 0;
    const bits = (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    return { width, height };
  }
  if (chunk === 'VP8X') {
    if (bytes.length < 30) return null;
    const width = readUint24LE(bytes, 24) + 1;
    const height = readUint24LE(bytes, 27) + 1;
    return { width, height };
  }
  return null;
}

export function validateMediaHeader(
  bytes: Uint8Array,
  options: MediaValidationOptions = {},
): MediaValidationResult {
  const maxBytes = options.maxBytes ?? MEDIA_RELAY_MAX_BYTES;
  const maxWidth = options.maxWidth ?? 4096;
  const maxHeight = options.maxHeight ?? 4096;

  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
    throw new ProtocolError(
      ErrorCode.E_MEDIA_INVALID,
      `Media byte length ${bytes.byteLength} outside allowed range (1..${maxBytes}).`,
    );
  }

  let mime: MediaMime | null = null;
  let dims: { width: number; height: number } | null = null;

  const png = parsePngDimensions(bytes);
  if (png) {
    mime = 'image/png';
    dims = png;
  } else {
    const jpeg = parseJpegDimensions(bytes);
    if (jpeg) {
      mime = 'image/jpeg';
      dims = jpeg;
    } else {
      const webp = parseWebpDimensions(bytes);
      if (webp) {
        mime = 'image/webp';
        dims = webp;
      }
    }
  }

  if (!mime || !dims) {
    throw new ProtocolError(
      ErrorCode.E_MEDIA_INVALID,
      'Unrecognized or truncated image header (only valid PNG, JPEG, or WebP allowed).',
    );
  }

  if (dims.width <= 0 || dims.height <= 0 || dims.width > maxWidth || dims.height > maxHeight) {
    throw new ProtocolError(
      ErrorCode.E_MEDIA_INVALID,
      `Image dimensions ${dims.width}x${dims.height} exceed allowed bounds (${maxWidth}x${maxHeight}).`,
    );
  }

  return {
    mime,
    width: dims.width,
    height: dims.height,
    byteLength: bytes.byteLength,
    sha256: sha256Hex(bytes),
  };
}

// ---------------------------------------------------------------------------
// Custom App SSRF Protection (Domains + Resolved IPv4/IPv6 + IPv4-Mapped IPv6)
// ---------------------------------------------------------------------------

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

function isBlockedIpv4Octets(octets: [number, number, number, number]): boolean {
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function parseIpv6Groups(rawIp: string): number[] | null {
  if (rawIp.includes('%')) {
    // Scoped link-local addresses must always be rejected
    return null;
  }
  let ip = rawIp.toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }

  // Handle trailing dotted IPv4 embedded in IPv6 (e.g. ::ffff:127.0.0.1)
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const octets = parseIpv4Octets(ip.slice(lastColon + 1));
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    ip = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dblSplit = ip.split('::');
  if (dblSplit.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (side === '') return [];
    const parts = side.split(':');
    const out: number[] = [];
    for (const part of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
      out.push(Number.parseInt(part, 16));
    }
    return out;
  };

  if (dblSplit.length === 1) {
    const groups = parseSide(dblSplit[0]!);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(dblSplit[0]!);
  const right = parseSide(dblSplit[1]!);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isBlockedIpAddress(ip: string): boolean {
  const trimmed = ip.trim();
  const ipv4 = parseIpv4Octets(trimmed);
  if (ipv4) {
    return isBlockedIpv4Octets(ipv4);
  }

  const groups = parseIpv6Groups(trimmed);
  if (!groups) {
    // Unparseable or scoped IP -> fail closed
    return true;
  }

  const allZeroPrefix5 =
    groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0;

  // :: or ::1
  if (allZeroPrefix5 && groups[5] === 0 && groups[6] === 0 && (groups[7] === 0 || groups[7] === 1)) {
    return true;
  }

  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
  if (allZeroPrefix5 && (groups[5] === 0xffff || groups[5] === 0)) {
    const hi = groups[6] ?? 0;
    const lo = groups[7] ?? 0;
    const embedded: [number, number, number, number] = [
      (hi >>> 8) & 0xff,
      hi & 0xff,
      (lo >>> 8) & 0xff,
      lo & 0xff,
    ];
    return isBlockedIpv4Octets(embedded);
  }

  // NAT64 64:ff9b::/96 (also 64:ff9b:1::/48)
  if (groups[0] === 0x0064 && groups[1] === 0xff9b) {
    const hi = groups[6] ?? 0;
    const lo = groups[7] ?? 0;
    return isBlockedIpv4Octets([(hi >>> 8) & 0xff, hi & 0xff, (lo >>> 8) & 0xff, lo & 0xff]);
  }

  // fc00::/7 Unique Local Addresses
  if (((groups[0] ?? 0) & 0xfe00) === 0xfc00) return true;
  // fe80::/10 Link-Local
  if (((groups[0] ?? 0) & 0xffc0) === 0xfe80) return true;
  // ff00::/8 Multicast
  if (((groups[0] ?? 0) & 0xff00) === 0xff00) return true;

  return false;
}

export function validateSsrfTarget(
  urlString: string,
  resolvedIps: readonly string[],
  approvedDomains: readonly string[],
): URL {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    throw new ProtocolError(ErrorCode.E_SSRF_BLOCKED, 'Invalid outbound URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new ProtocolError(ErrorCode.E_SSRF_BLOCKED, 'Only HTTPS outbound requests are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new ProtocolError(ErrorCode.E_SSRF_BLOCKED, 'URL credentials are forbidden.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw new ProtocolError(ErrorCode.E_SSRF_BLOCKED, 'Localhost domains are blocked.');
  }

  const normalizedApproved = new Set(approvedDomains.map((d) => d.trim().toLowerCase()));
  if (!normalizedApproved.has(hostname)) {
    throw new ProtocolError(
      ErrorCode.E_SSRF_BLOCKED,
      `Domain "${hostname}" is not in the Host-approved allowlist.`,
    );
  }

  if (resolvedIps.length === 0) {
    throw new ProtocolError(
      ErrorCode.E_SSRF_BLOCKED,
      'DNS resolution yielded no IP addresses (fail-closed).',
    );
  }

  for (const ip of resolvedIps) {
    if (isBlockedIpAddress(ip)) {
      throw new ProtocolError(
        ErrorCode.E_SSRF_BLOCKED,
        `Resolved IP "${ip}" falls in a blocked/private/loopback range.`,
      );
    }
  }

  return parsed;
}
