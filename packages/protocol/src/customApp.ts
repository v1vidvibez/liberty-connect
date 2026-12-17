import { z } from 'zod';
import { CustomAppPermissionSchema } from './envelope.js';
import { ErrorCode, ProtocolError } from './errors.js';
import { isBlockedIpAddress, sha256Hex } from './security.js';

export const LCAPP_MAX_FILE_BYTES = 128 * 1024;
export const LCAPP_SANDBOX_ATTR = 'allow-scripts' as const;
export const LCAPP_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'" as const;

export const LcAppManifestSchema = z.object({
  schemaVersion: z.literal(1),
  appId: z.string().regex(/^[a-z0-9-]{3,40}$/),
  name: z.string().trim().min(2).max(48),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  author: z.string().trim().min(1).max(48).default('Community'),
  description: z.string().trim().max(240),
  permissions: z.array(CustomAppPermissionSchema).max(4).default([]),
  approvedDomains: z.array(z.string().trim().min(3).max(128)).max(10).default([]),
  storageQuotaBytes: z.number().int().min(0).max(256 * 1024).default(64 * 1024),
  iconSvg: z.string().max(16 * 1024).optional(),
});
export type LcAppManifest = z.infer<typeof LcAppManifestSchema>;

export interface ParsedLcApp {
  manifest: LcAppManifest;
  htmlSource: string;
  sha256: string;
  byteLength: number;
  sandbox: typeof LCAPP_SANDBOX_ATTR;
  csp: typeof LCAPP_CSP;
}

const MANIFEST_SCRIPT_RE =
  /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;

const BLOCKED_V2_HOST_RE = new RegExp(['api', 'erlc', 'gg'].join('\\.'), 'i');
const BLOCKED_V1_HOST_RE = new RegExp(['api', 'policeroleplay', 'community'].join('\\.'), 'i');
const BLOCKED_KEY_HEADER_RE = new RegExp(['Server', 'Key'].join('-'), 'i');

const FORBIDDEN_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'Node require()', re: /\brequire\s*\(/i },
  { name: 'Electron ipcRenderer', re: /\bipcRenderer\b/i },
  { name: 'Electron contextBridge', re: /\bcontextBridge\b/i },
  { name: 'Electron nodeIntegration', re: /\bnodeIntegration\b/i },
  { name: 'Node child_process', re: /\bchild_process\b/i },
  { name: 'Node process.env', re: /\bprocess\.env\b/i },
  { name: 'file:// URI', re: /file:\/\//i },
  { name: 'ER:LC API v2 host', re: BLOCKED_V2_HOST_RE },
  { name: 'ER:LC API v1 host', re: BLOCKED_V1_HOST_RE },
  { name: 'Server auth key literal', re: BLOCKED_KEY_HEADER_RE },
  { name: '<base> tag', re: /<base\b/i },
  { name: 'nested <iframe> tag', re: /<iframe\b/i },
  { name: 'external <script src>', re: /<script\b[^>]*\bsrc\s*=/i },
  { name: 'external <link href>', re: /<link\b[^>]*\bhref\s*=\s*["']https?:/i },
  { name: 'localhost URL', re: /https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|\[::1\])/i },
];

function isValidPublicHostname(domain: string): boolean {
  const lower = domain.trim().toLowerCase();
  if (!lower || lower.includes('/') || lower.includes(':') || lower.includes('*')) {
    return false;
  }
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) {
    return false;
  }
  // Reject bare IPv4 literals
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(lower) || isBlockedIpAddress(lower) === false && /^\d+\.\d+\.\d+\.\d+$/.test(lower)) {
    return false;
  }
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(lower);
}

export function parseAndValidateLcAppHtml(
  htmlSource: string,
  options: { hostApprovedDomains?: readonly string[] } = {},
): ParsedLcApp {
  const bytes = new TextEncoder().encode(htmlSource);
  if (bytes.byteLength === 0 || bytes.byteLength > LCAPP_MAX_FILE_BYTES) {
    throw new ProtocolError(
      ErrorCode.E_TOO_LARGE,
      `.lcapp.html byte size (${bytes.byteLength}) must be between 1 and ${LCAPP_MAX_FILE_BYTES} bytes.`,
    );
  }

  const manifestMatches: string[] = [];
  for (const match of htmlSource.matchAll(MANIFEST_SCRIPT_RE)) {
    const attrs = match[1] ?? '';
    const hasId = /\bid\s*=\s*["']lc-manifest["']/i.test(attrs);
    const hasType = /\btype\s*=\s*["']application\/json["']/i.test(attrs);
    if (hasId && hasType) {
      manifestMatches.push((match[2] ?? '').trim());
    }
  }

  if (manifestMatches.length !== 1) {
    throw new ProtocolError(
      ErrorCode.E_SCHEMA,
      manifestMatches.length === 0
        ? 'Missing <script type="application/json" id="lc-manifest"> block in .lcapp.html.'
        : 'Duplicate #lc-manifest blocks found in .lcapp.html.',
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(manifestMatches[0]!);
  } catch {
    throw new ProtocolError(ErrorCode.E_SCHEMA, 'Malformed JSON inside #lc-manifest.');
  }

  const manifestResult = LcAppManifestSchema.safeParse(parsedJson);
  if (!manifestResult.success) {
    throw new ProtocolError(ErrorCode.E_SCHEMA, 'Invalid .lcapp.html manifest schema.', {
      issues: manifestResult.error.issues,
    });
  }
  const manifest = manifestResult.data;

  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(htmlSource)) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        `.lcapp.html contains forbidden construct: ${rule.name}.`,
      );
    }
  }

  if (manifest.iconSvg) {
    if (/<script\b|\bon\w+\s*=|javascript:/i.test(manifest.iconSvg)) {
      throw new ProtocolError(
        ErrorCode.E_FORBIDDEN,
        '.lcapp.html iconSvg contains unsafe script or event handler.',
      );
    }
  }

  const normalizedApproved = new Set(
    (options.hostApprovedDomains ?? []).map((d) => d.trim().toLowerCase()),
  );

  for (const domain of manifest.approvedDomains) {
    const lower = domain.trim().toLowerCase();
    if (!isValidPublicHostname(lower)) {
      throw new ProtocolError(
        ErrorCode.E_SSRF_BLOCKED,
        `Invalid or private domain "${domain}" in .lcapp.html manifest.`,
      );
    }
    if (options.hostApprovedDomains && !normalizedApproved.has(lower)) {
      throw new ProtocolError(
        ErrorCode.E_SSRF_BLOCKED,
        `Domain "${domain}" is not in the Host-approved outbound domain allowlist.`,
      );
    }
  }

  return {
    manifest,
    htmlSource,
    sha256: sha256Hex(bytes),
    byteLength: bytes.byteLength,
    sandbox: LCAPP_SANDBOX_ATTR,
    csp: LCAPP_CSP,
  };
}
