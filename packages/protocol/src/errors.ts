export const ErrorCode = {
  E_AUTH: 'E_AUTH',
  E_FORBIDDEN: 'E_FORBIDDEN',
  E_RATE_LIMITED: 'E_RATE_LIMITED',
  E_REPLAY: 'E_REPLAY',
  E_SCHEMA: 'E_SCHEMA',
  E_TOO_LARGE: 'E_TOO_LARGE',
  E_NOT_FOUND: 'E_NOT_FOUND',
  E_EXPIRED: 'E_EXPIRED',
  E_INVITE_LOCKED: 'E_INVITE_LOCKED',
  E_ERLC_TRUSTED_IP_4000: 'E_ERLC_TRUSTED_IP_4000',
  E_SAFE_STORAGE_UNAVAILABLE: 'E_SAFE_STORAGE_UNAVAILABLE',
  E_SSRF_BLOCKED: 'E_SSRF_BLOCKED',
  E_UNVERIFIED_CALIBRATION: 'E_UNVERIFIED_CALIBRATION',
  E_MEDIA_INVALID: 'E_MEDIA_INVALID',
  E_HOST_OFFLINE: 'E_HOST_OFFLINE',
  E_INVALID_TRANSITION: 'E_INVALID_TRANSITION',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export class ProtocolError extends Error {
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ProtocolError';
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
