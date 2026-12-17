import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { ErrorCode, ProtocolError, type ActorContext } from '@liberty-connect/protocol';
import { CommandService } from '../../apps/host/src/main/commandService.js';
import { ErlcApiV2Client, sanitizeErlcV2Response } from '../../apps/host/src/main/erlcClient.js';
import { HostSecretVault, type VaultDiskAdapter } from '../../apps/host/src/main/vault.js';

function createMemoryDisk(): VaultDiskAdapter & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    read: (slot) => files.get(slot) ?? null,
    write: (slot, data) => {
      files.set(slot, new Uint8Array(data));
    },
    remove: (slot) => {
      files.delete(slot);
    },
  };
}

describe('HostSecretVault (Fail-Closed safeStorage)', () => {
  it('persists encrypted blobs via safeStorage when DPAPI is available', () => {
    const disk = createMemoryDisk();
    const vault = new HostSecretVault({
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (plain) => Buffer.from(`ENC:${plain}`, 'utf8'),
        decryptString: (buf) => Buffer.from(buf).toString('utf8').replace(/^ENC:/, ''),
      },
      disk,
    });

    vault.setServerKey('my-secret-erlc-key');
    expect(vault.getStatus().persistenceMode).toBe('dpapi');
    expect(vault.getStatus().hasServerKey).toBe(true);
    expect(disk.files.has('erlc-server-key.bin')).toBe(true);
    expect(Buffer.from(disk.files.get('erlc-server-key.bin')!).toString('utf8')).toBe(
      'ENC:my-secret-erlc-key',
    );
  });

  it('refuses disk writes and stays strictly memory-only when OS encryption is unavailable', () => {
    const disk = createMemoryDisk();
    const vault = new HostSecretVault({
      safeStorage: {
        isEncryptionAvailable: () => false,
        encryptString: () => {
          throw new Error('Should never be called');
        },
        decryptString: () => {
          throw new Error('Should never be called');
        },
      },
      disk,
    });

    vault.setServerKey('session-only-secret');
    vault.setFirebaseAuthSecret({ mode: 'anonymous' });
    vault.getOrCreateInviteHmacKey();

    expect(vault.getStatus().encryptionAvailable).toBe(false);
    expect(vault.getStatus().persistenceMode).toBe('memory_only');
    expect(vault.getServerKey()).toBe('session-only-secret');
    expect(disk.files.size).toBe(0);
  });
});

describe('ER:LC API v2 Mock Server, Sanitizer & Command Honesty', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
          }),
      ),
    );
  });

  async function startMockServer(
    handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void,
  ): Promise<string> {
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += String(chunk);
      });
      req.on('end', () => handler(req, res, body));
    });
    servers.push(srv);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected AddressInfo');
    return `http://127.0.0.1:${addr.port}/v2`;
  }

  it('strips JoinKey/OwnerId secrets and preserves full unclamped world coordinates', () => {
    const sanitized = sanitizeErlcV2Response(
      {
        Name: 'Liberty RP',
        CurrentPlayers: 1,
        MaxPlayers: 40,
        JoinKey: 'SECRET-JOIN-KEY',
        OwnerId: 999888777,
        Players: [
          {
            Player: 'OfficerAlex:12345',
            Team: 'Sheriff',
            Location: {
              LocationX: -19500,
              LocationZ: 26400,
              StreetName: 'Liberty Boulevard',
              PostalCode: '101',
            },
          },
        ],
      },
      1_700_000_000_000,
    );

    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain('SECRET-JOIN-KEY');
    expect(serialized).not.toContain('999888777');
    expect(sanitized.players[0]?.username).toBe('OfficerAlex');
    expect(sanitized.players[0]?.role).toBe('police');
    expect(sanitized.players[0]?.x).toBe(-19500);
    expect(sanitized.players[0]?.z).toBe(26400);
  });

  it('backs off on GET 429 Retry-After and 503, then succeeds', async () => {
    let getCount = 0;
    const sleeps: number[] = [];

    const baseUrl = await startMockServer((req, res) => {
      if (req.url?.startsWith('/v2/server')) {
        getCount += 1;
        if (getCount === 1) {
          res.writeHead(429, { 'Retry-After': '1', 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Rate limited' }));
          return;
        }
        if (getCount === 2) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Transient error' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            Name: 'Recovered Server',
            CurrentPlayers: 1,
            MaxPlayers: 40,
            Players: [
              {
                Player: 'UnitOne:10',
                Team: 'Police',
                Location: { LocationX: -4800, LocationZ: 5100, StreetName: 'Highway 55', PostalCode: '210' },
              },
            ],
          }),
        );
      }
    });

    const client = new ErlcApiV2Client({
      baseUrl,
      getServerKey: () => 'test-key-123',
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      baseBackoffMs: 100,
    });

    const snap = await client.getServerSnapshot(['players', 'commandLogs']);
    expect(getCount).toBe(3);
    expect(sleeps[0]).toBe(1000);
    expect(sleeps[1]).toBe(200);
    expect(snap.serverName).toBe('Recovered Server');
    expect(snap.players[0]?.x).toBe(-4800);
  });

  it('NEVER auto-retries POST /v2/server/command on HTTP 500 and surfaces error 4000 cleanly', async () => {
    let postCount = 0;
    let mode: '500' | '4000' | '200' = '500';

    const baseUrl = await startMockServer((req, res) => {
      if (req.method === 'POST' && req.url === '/v2/server/command') {
        postCount += 1;
        if (mode === '500') {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Internal Error' }));
          return;
        }
        if (mode === '4000') {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 4000, message: 'Trusted IP not allowed' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      }
    });

    const client = new ErlcApiV2Client({
      baseUrl,
      getServerKey: () => 'test-key-123',
      sleepFn: async () => undefined,
    });

    await expect(client.postServerCommand(':h Test')).rejects.toThrow(ProtocolError);
    expect(postCount).toBe(1);

    mode = '4000';
    await expect(client.postServerCommand(':h Test')).rejects.toMatchObject({
      code: ErrorCode.E_ERLC_TRUSTED_IP_4000,
    });
    expect(postCount).toBe(2);

    // CommandService validation, RBAC, and 3-state honesty lifecycle
    mode = '200';
    let nowMs = 1_700_000_000_000;
    const cmdSvc = new CommandService({ erlcClient: client, now: () => nowMs });
    const police: ActorContext = { uid: 'leo-1', role: 'police', isHost: false };
    const civ: ActorContext = { uid: 'civ-1', role: 'civilian', isHost: false };

    await expect(
      cmdSvc.executeCommand(civ, 'CivUser', {
        command: ':h Denied',
        nonce: 'nonce_1234567890abcdef',
        ts: nowMs,
      }),
    ).rejects.toMatchObject({ code: ErrorCode.E_FORBIDDEN });

    await expect(
      cmdSvc.executeCommand(police, 'Officer1', {
        command: ':h Line1\n:ban All',
        nonce: 'nonce_2234567890abcdef',
        ts: nowMs,
      }),
    ).rejects.toMatchObject({ code: ErrorCode.E_SCHEMA });

    await expect(
      cmdSvc.executeCommand(police, 'Officer1', {
        command: ':shutdown',
        nonce: 'nonce_3234567890abcdef',
        ts: nowMs,
      }),
    ).rejects.toMatchObject({ code: ErrorCode.E_FORBIDDEN });

    const receipt = await cmdSvc.executeCommand(police, 'Officer1', {
      command: ':h Patrol active',
      nonce: 'nonce_4234567890abcdef',
      ts: nowMs,
    });
    expect(receipt.apiAccepted).toBe(true);
    expect(receipt.observedInCommandLog).toBe(false);
    expect(receipt.inGameVisibleEffectVerified).toBe(false);

    nowMs += 2000;
    const updated = cmdSvc.reconcileWithCommandLogs([
      { player: 'Host', command: ':h Patrol active', timestamp: nowMs },
    ]);
    expect(updated).toBe(1);
    const latest = cmdSvc.getReceipts()[0]!;
    expect(latest.apiAccepted).toBe(true);
    expect(latest.observedInCommandLog).toBe(true);
    expect(latest.inGameVisibleEffectVerified).toBe(false);
  });
});
