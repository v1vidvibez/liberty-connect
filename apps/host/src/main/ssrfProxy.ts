import dns from 'node:dns/promises';
import {
  ErrorCode,
  ProtocolError,
  validateSsrfTarget,
} from '@liberty-connect/protocol';

export const MAX_REDIRECT_HOPS = 3;
export const MAX_PROXY_RESPONSE_BYTES = 256 * 1024;

export type DnsLookupFn = (hostname: string) => Promise<string[]>;

export async function defaultDnsLookup(hostname: string): Promise<string[]> {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => r.address);
}

export interface SsrfProxyOptions {
  approvedDomains: readonly string[];
  dnsLookup?: DnsLookupFn;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

export interface SsrfProxyResponse {
  status: number;
  contentType: string;
  body: string;
  finalUrl: string;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * SSRF-hardened outbound fetch proxy for approved Custom Apps.
 * - Enforces HTTPS + Host domain allowlist
 * - Resolves DNS before connect and blocks private/loopback/CGNAT/link-local/IPv4-mapped IPv6
 * - Uses redirect: 'manual' and re-validates every redirect hop (max 3 hops)
 */
export async function fetchForCustomApp(
  initialUrl: string,
  options: SsrfProxyOptions,
): Promise<SsrfProxyResponse> {
  const dnsLookup = options.dnsLookup ?? defaultDnsLookup;
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const maxBytes = options.maxBytes ?? MAX_PROXY_RESPONSE_BYTES;

  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(currentUrl);
    } catch {
      throw new ProtocolError(ErrorCode.E_SSRF_BLOCKED, 'Malformed URL in custom app fetch.');
    }

    let resolvedIps: string[];
    try {
      resolvedIps = await dnsLookup(parsedUrl.hostname);
    } catch {
      throw new ProtocolError(
        ErrorCode.E_SSRF_BLOCKED,
        `DNS resolution failed for "${parsedUrl.hostname}".`,
      );
    }

    const validatedUrl = validateSsrfTarget(
      parsedUrl.toString(),
      resolvedIps,
      options.approvedDomains,
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let res: Response;
    try {
      res = await fetchFn(validatedUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'application/json, text/plain;q=0.9',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (REDIRECT_STATUSES.has(res.status)) {
      if (hop >= MAX_REDIRECT_HOPS) {
        throw new ProtocolError(
          ErrorCode.E_SSRF_BLOCKED,
          `Exceeded maximum redirect hops (${MAX_REDIRECT_HOPS}).`,
        );
      }
      const location = res.headers.get('location');
      if (!location) {
        throw new ProtocolError(
          ErrorCode.E_SSRF_BLOCKED,
          'Redirect response missing Location header.',
        );
      }
      currentUrl = new URL(location, validatedUrl).toString();
      continue;
    }

    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new ProtocolError(
        ErrorCode.E_TOO_LARGE,
        `Custom app fetch response exceeded ${maxBytes} bytes.`,
      );
    }

    return {
      status: res.status,
      contentType: res.headers.get('content-type') ?? 'text/plain',
      body: new TextDecoder().decode(buf),
      finalUrl: validatedUrl.toString(),
    };
  }

  throw new ProtocolError(ErrorCode.E_SSRF_BLOCKED, 'Redirect limit exceeded.');
}
