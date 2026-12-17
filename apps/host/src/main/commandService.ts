import { randomBytes } from 'node:crypto';
import {
  ErrorCode,
  NonceReplayGuard,
  ProtocolError,
  TokenBucketRateLimiter,
  can,
  type ActorContext,
  type CommandReceipt,
} from '@liberty-connect/protocol';
import type { ErlcApiV2Client, SanitizedCommandLogEntry } from './erlcClient.js';

export const DEFAULT_COMMAND_PREFIXES = [
  ':h ',
  ':m ',
  ':pm ',
  ':hint ',
  ':weather ',
  ':time ',
] as const;

export interface ExecuteCommandInput {
  command: string;
  nonce: string;
  ts: number;
}

export class CommandService {
  private readonly erlcClient: ErlcApiV2Client;
  private readonly now: () => number;
  private readonly replayGuard: NonceReplayGuard;
  private readonly rateLimiter: TokenBucketRateLimiter;
  private allowedPrefixes: string[];
  private readonly receipts: CommandReceipt[] = [];

  constructor(options: {
    erlcClient: ErlcApiV2Client;
    allowedPrefixes?: readonly string[];
    now?: () => number;
  }) {
    this.erlcClient = options.erlcClient;
    this.now = options.now ?? (() => Date.now());
    this.allowedPrefixes = [...(options.allowedPrefixes ?? DEFAULT_COMMAND_PREFIXES)];
    this.replayGuard = new NonceReplayGuard({ now: this.now });
    this.rateLimiter = new TokenBucketRateLimiter({
      capacity: 4,
      refillPerSecond: 0.5,
      now: this.now,
    });
  }

  setAllowedPrefixes(prefixes: readonly string[]): void {
    this.allowedPrefixes = prefixes
      .map((p) => p.trimStart())
      .filter((p) => p.length > 0);
  }

  getAllowedPrefixes(): string[] {
    return [...this.allowedPrefixes];
  }

  getReceipts(): CommandReceipt[] {
    return [...this.receipts].sort((a, b) => b.requestedAt - a.requestedAt);
  }

  validateCommandText(rawCommand: string): string {
    if (/[\r\n\0]/.test(rawCommand)) {
      throw new ProtocolError(
        ErrorCode.E_SCHEMA,
        'Commands must be strictly single-line without newline or NUL characters.',
      );
    }
    const normalized = rawCommand.trim();
    if (!normalized || normalized.length > 256) {
      throw new ProtocolError(ErrorCode.E_SCHEMA, 'Command must be 1..256 characters.');
    }
    const allowed = this.allowedPrefixes.some((prefix) =>
      normalized.toLowerCase().startsWith(prefix.toLowerCase()),
    );
    if (!allowed) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        `Command prefix is not in the Host allowlist (${this.allowedPrefixes.join(', ')}).`,
      );
    }
    return normalized;
  }

  async executeCommand(
    actor: ActorContext,
    username: string,
    input: ExecuteCommandInput,
  ): Promise<CommandReceipt> {
    const canExecute =
      actor.role === 'owner_host'
        ? can(actor.role, 'host.manager', { isHostLocal: actor.isHost })
        : can(actor.role, 'mdt.command.execute');

    if (!canExecute) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        'Role is not permitted to execute remote server commands.',
      );
    }

    this.rateLimiter.assertAllowed(actor.uid, 1);
    this.replayGuard.verifyAndConsume(actor.uid, input.nonce, input.ts);
    const command = this.validateCommandText(input.command);

    const requestedAt = this.now();
    const receiptId = `cmd-${requestedAt}-${randomBytes(4).toString('hex')}`;

    try {
      await this.erlcClient.postServerCommand(command);
      const receipt: CommandReceipt = {
        receiptId,
        command,
        requestedByUid: actor.uid,
        requestedByUsername: username,
        requestedAt,
        apiAccepted: true,
        observedInCommandLog: false,
        inGameVisibleEffectVerified: false,
        erlcErrorCode: null,
        statusDetail:
          'API Accepted — awaiting ER:LC commandLog observation; in-game effect requires user confirmation.',
      };
      this.receipts.unshift(receipt);
      if (this.receipts.length > 200) this.receipts.pop();
      return receipt;
    } catch (err) {
      const protocolErr = err instanceof ProtocolError ? err : null;
      const erlcErrorCode =
        protocolErr?.code === ErrorCode.E_ERLC_TRUSTED_IP_4000
          ? 4000
          : typeof protocolErr?.details?.erlcErrorCode === 'number'
            ? protocolErr.details.erlcErrorCode
            : null;

      const receipt: CommandReceipt = {
        receiptId,
        command,
        requestedByUid: actor.uid,
        requestedByUsername: username,
        requestedAt,
        apiAccepted: false,
        observedInCommandLog: false,
        inGameVisibleEffectVerified: false,
        erlcErrorCode,
        statusDetail:
          erlcErrorCode === 4000
            ? 'ER:LC Error 4000: Trusted IP / Remote Server Management authorization required.'
            : (protocolErr?.message ?? 'ER:LC command POST rejected or failed.'),
      };
      this.receipts.unshift(receipt);
      if (this.receipts.length > 200) this.receipts.pop();
      throw err;
    }
  }

  /**
   * Correlates accepted commands against official ER:LC v2 commandLogs.
   * NEVER sets inGameVisibleEffectVerified to true automatically.
   */
  reconcileWithCommandLogs(logs: readonly SanitizedCommandLogEntry[]): number {
    let updatedCount = 0;
    for (let i = 0; i < this.receipts.length; i += 1) {
      const receipt = this.receipts[i]!;
      if (!receipt.apiAccepted || receipt.observedInCommandLog) continue;

      const normCmd = receipt.command.trim().toLowerCase();
      const matched = logs.some(
        (entry) =>
          entry.timestamp >= receipt.requestedAt - 5000 &&
          entry.command.trim().toLowerCase() === normCmd,
      );

      if (matched) {
        this.receipts[i] = {
          ...receipt,
          observedInCommandLog: true,
          inGameVisibleEffectVerified: false,
          statusDetail:
            'Observed in ER:LC commandLog — in-game visible effect remains unverified until confirmed.',
        };
        updatedCount += 1;
      }
    }
    return updatedCount;
  }
}
