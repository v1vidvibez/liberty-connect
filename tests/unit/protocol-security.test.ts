import { describe, expect, it } from 'vitest';
import {
  ErrorCode,
  InviteAttemptTracker,
  MAX_CONTROL_FRAME_BYTES,
  NonceReplayGuard,
  ProtocolError,
  TokenBucketRateLimiter,
  parseEnvelope,
  redactLogMessage,
  sanitizeLogRecord,
  validateMediaHeader,
  validateSsrfTarget,
} from '@liberty-connect/protocol';

function buildMinimalPng(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(32);
  // PNG signature
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length = 13
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  // 'IHDR'
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes[24] = 8; // bit depth
  bytes[25] = 6; // RGBA
  return bytes;
}

function buildMinimalJpeg(width: number, height: number): Uint8Array {
  // SOI (2) + SOF0 marker (2) + len=11 (2) + precision (1) + height (2) + width (2) + components (4) + EOI (2)
  const bytes = new Uint8Array(17);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xc0;
  view.setUint16(4, 11, false);
  bytes[6] = 8;
  view.setUint16(7, height, false);
  view.setUint16(9, width, false);
  bytes[11] = 1;
  bytes[15] = 0xff;
  bytes[16] = 0xd9;
  return bytes;
}

function buildMinimalWebpVp8x(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  bytes.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  bytes.set([0x56, 0x50, 0x38, 0x58], 12); // VP8X
  const wMinus1 = width - 1;
  const hMinus1 = height - 1;
  bytes[24] = wMinus1 & 0xff;
  bytes[25] = (wMinus1 >> 8) & 0xff;
  bytes[26] = (wMinus1 >> 16) & 0xff;
  bytes[27] = hMinus1 & 0xff;
  bytes[28] = (hMinus1 >> 8) & 0xff;
  bytes[29] = (hMinus1 >> 16) & 0xff;
  return bytes;
}

describe('Protocol Envelope & Replay/Rate Guards', () => {
  it('parses valid control envelopes and rejects payloads > 64 KiB', () => {
    const valid = JSON.stringify({
      v: 1,
      id: 'msg-1',
      type: 'ping',
      ts: 1_700_000_000_000,
      nonce: 'nonce_0123456789abcdef',
      payload: { ok: true },
    });
    expect(parseEnvelope(valid).type).toBe('ping');

    const oversized = JSON.stringify({
      v: 1,
      id: 'msg-2',
      type: 'blob',
      ts: 1_700_000_000_000,
      nonce: 'nonce_0123456789abcdef',
      payload: 'x'.repeat(MAX_CONTROL_FRAME_BYTES + 10),
    });
    expect(() => parseEnvelope(oversized)).toThrowError(ProtocolError);
    try {
      parseEnvelope(oversized);
    } catch (err) {
      expect((err as ProtocolError).code).toBe(ErrorCode.E_TOO_LARGE);
    }
  });

  it('enforces NonceReplayGuard freshness, duplicate rejection, and TTL eviction', () => {
    let nowMs = 1_000_000;
    const guard = new NonceReplayGuard({
      clockSkewMs: 30_000,
      ttlMs: 120_000,
      now: () => nowMs,
    });

    guard.verifyAndConsume('sess-1', 'nonce_abcdefghijklmnop', nowMs);
    expect(() => guard.verifyAndConsume('sess-1', 'nonce_abcdefghijklmnop', nowMs)).toThrowError(
      ProtocolError,
    );
    expect(() =>
      guard.verifyAndConsume('sess-1', 'nonce_fresh_1234567890', nowMs - 45_000),
    ).toThrowError(ProtocolError);
    expect(() =>
      guard.verifyAndConsume('sess-1', 'nonce_future_123456789', nowMs + 45_000),
    ).toThrowError(ProtocolError);

    nowMs += 130_000;
    // Previous nonce expired from TTL window, so with a fresh timestamp it is evicted cleanly
    guard.verifyAndConsume('sess-1', 'nonce_abcdefghijklmnop', nowMs);
  });

  it('enforces TokenBucketRateLimiter burst, exhaustion, and refill', () => {
    let nowMs = 10_000;
    const limiter = new TokenBucketRateLimiter({
      capacity: 2,
      refillPerSecond: 1,
      now: () => nowMs,
    });

    expect(limiter.consume('u1')).toBe(true);
    expect(limiter.consume('u1')).toBe(true);
    expect(limiter.consume('u1')).toBe(false);
    expect(() => limiter.assertAllowed('u1')).toThrowError(ProtocolError);

    nowMs += 1_500;
    expect(limiter.consume('u1')).toBe(true);
  });

  it('locks invite permanently after 5 failed attempts and rate-limits client', () => {
    let nowMs = 50_000;
    const tracker = new InviteAttemptTracker({ maxAttempts: 5, now: () => nowMs });

    for (let i = 0; i < 4; i += 1) {
      tracker.assertNotLocked('inv-1');
      const state = tracker.recordFailure('inv-1');
      expect(state.locked).toBe(false);
    }
    const fifth = tracker.recordFailure('inv-1');
    expect(fifth.locked).toBe(true);

    expect(() => tracker.assertNotLocked('inv-1')).toThrowError(ProtocolError);
    try {
      tracker.assertNotLocked('inv-1');
    } catch (err) {
      expect((err as ProtocolError).code).toBe(ErrorCode.E_INVITE_LOCKED);
    }

    // Pre-auth client rate limiting
    for (let i = 0; i < 5; i += 1) {
      tracker.checkClientRate('client-ip-1');
    }
    expect(() => tracker.checkClientRate('client-ip-1')).toThrowError(ProtocolError);
    nowMs += 10_000;
    tracker.checkClientRate('client-ip-1');
  });
});

describe('Log Redaction Safety', () => {
  it('redacts secrets while preserving SHA-256 hashes, signatures, UUIDs, and binary chunks', () => {
    const sha = 'a'.repeat(64);
    const sig = 'b'.repeat(128);
    const chunkBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk';
    const record = {
      serverKey: 'ERLC-SECRET-KEY-12345',
      authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
      joinKey: 'join-secret-999',
      token: 'sess-token-xyz',
      pinHash: 'scrypt$salt$hash',
      ownerId: '123456789',
      sha256: sha,
      signature: sig,
      id: '550e8400-e29b-41d4-a716-446655440000',
      chunkBase64,
      nested: {
        message: 'Server-Key: secret_abc Bearer tok_1234567890 digest=' + sha,
      },
    };

    const sanitized = sanitizeLogRecord(record);
    expect(sanitized.serverKey).toBe('[REDACTED]');
    expect(sanitized.authorization).toBe('[REDACTED]');
    expect(sanitized.joinKey).toBe('[REDACTED]');
    expect(sanitized.token).toBe('[REDACTED]');
    expect(sanitized.pinHash).toBe('[REDACTED]');
    expect(sanitized.ownerId).toBe('[REDACTED]');

    // Structured cryptographic digests & media chunks are untouched
    expect(sanitized.sha256).toBe(sha);
    expect(sanitized.signature).toBe(sig);
    expect(sanitized.id).toBe('550e8400-e29b-41d4-a716-446655440000');
    expect(sanitized.chunkBase64).toBe(chunkBase64);

    expect(sanitized.nested.message).not.toContain('secret_abc');
    expect(sanitized.nested.message).not.toContain('tok_1234567890');
    expect(sanitized.nested.message).toContain(sha);
    expect(redactLogMessage(`hash=${sha}`)).toBe(`hash=${sha}`);
  });
});

describe('Binary Media Header Validation', () => {
  it('accepts valid PNG, JPEG, and WebP images with real dimensions and SHA-256', () => {
    const png = validateMediaHeader(buildMinimalPng(640, 480));
    expect(png.mime).toBe('image/png');
    expect(png.width).toBe(640);
    expect(png.height).toBe(480);
    expect(png.sha256).toMatch(/^[0-9a-f]{64}$/);

    const jpg = validateMediaHeader(buildMinimalJpeg(1280, 720));
    expect(jpg.mime).toBe('image/jpeg');
    expect(jpg.width).toBe(1280);
    expect(jpg.height).toBe(720);

    const webp = validateMediaHeader(buildMinimalWebpVp8x(800, 600));
    expect(webp.mime).toBe('image/webp');
    expect(webp.width).toBe(800);
    expect(webp.height).toBe(600);
  });

  it('rejects disguised HTML, truncated headers, oversized dimensions, and > 512 KB files', () => {
    const fakePng = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    expect(() => validateMediaHeader(fakePng)).toThrowError(ProtocolError);

    const truncatedPng = buildMinimalPng(100, 100).subarray(0, 12);
    expect(() => validateMediaHeader(truncatedPng)).toThrowError(ProtocolError);

    const hugeDims = buildMinimalPng(9000, 9000);
    expect(() => validateMediaHeader(hugeDims)).toThrowError(ProtocolError);

    const oversized = new Uint8Array(512 * 1024 + 1);
    oversized.set(buildMinimalPng(100, 100), 0);
    expect(() => validateMediaHeader(oversized)).toThrowError(ProtocolError);
  });
});

describe('SSRF Guard (Domains + Resolved IPv4/IPv6 + IPv4-Mapped IPv6)', () => {
  const approved = ['api.example.com', 'cdn.partner.org'];

  it('allows approved HTTPS URLs resolving to public IPs', () => {
    const url = validateSsrfTarget('https://api.example.com/v1/feed', ['93.184.216.34'], approved);
    expect(url.hostname).toBe('api.example.com');
  });

  it('blocks unapproved domains, non-HTTPS, credentials, and private/loopback/CGNAT/IPv6-mapped IPs', () => {
    expect(() =>
      validateSsrfTarget('https://evil.example.com/data', ['93.184.216.34'], approved),
    ).toThrowError(ProtocolError);
    expect(() =>
      validateSsrfTarget('http://api.example.com/data', ['93.184.216.34'], approved),
    ).toThrowError(ProtocolError);
    expect(() =>
      validateSsrfTarget('https://user:pass@api.example.com/data', ['93.184.216.34'], approved),
    ).toThrowError(ProtocolError);

    const blockedIps = [
      '127.0.0.1',
      '127.0.1.5',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      '::',
      'fe80::1',
      'fe80::1%eth0',
      'fc00::1',
      'fd12:3456:789a::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      '0:0:0:0:0:ffff:192.168.1.10',
    ];

    for (const ip of blockedIps) {
      expect(() =>
        validateSsrfTarget('https://api.example.com/v1/feed', [ip], approved),
      ).toThrowError(ProtocolError);
    }
  });
});
