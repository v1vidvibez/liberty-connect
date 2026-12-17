import { describe, expect, it } from 'vitest';
import {
  ErrorCode,
  LCAPP_CSP,
  LCAPP_MAX_FILE_BYTES,
  LCAPP_SANDBOX_ATTR,
  ProtocolError,
  parseAndValidateLcAppHtml,
} from '@liberty-connect/protocol';

function wrapLcApp(manifestJson: string, bodyHtml: string): string {
  return `<!doctype html>
<html>
  <head><title>Test App</title></head>
  <body>
    <script type="application/json" id="lc-manifest">${manifestJson}</script>
    ${bodyHtml}
  </body>
</html>`;
}

describe('.lcapp.html Parser & Sandbox Validator', () => {
  it('parses valid .lcapp.html with manifest, computes SHA-256, and returns strict sandbox & CSP', () => {
    const html = wrapLcApp(
      JSON.stringify({
        schemaVersion: 1,
        appId: 'unit-timer',
        name: 'Unit Shift Timer',
        version: '1.0.0',
        author: 'CommunityDev',
        description: 'Tracks shift duration locally.',
        permissions: ['storage.local'],
        approvedDomains: ['api.example.com'],
        storageQuotaBytes: 32768,
      }),
      '<main><h1>Shift Timer</h1><script>document.title="ok";</script></main>',
    );

    const parsed = parseAndValidateLcAppHtml(html, {
      hostApprovedDomains: ['api.example.com'],
    });
    expect(parsed.manifest.appId).toBe('unit-timer');
    expect(parsed.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.sandbox).toBe(LCAPP_SANDBOX_ATTR);
    expect(parsed.sandbox).not.toContain('allow-same-origin');
    expect(parsed.csp).toBe(LCAPP_CSP);
  });

  it('rejects missing, duplicate, or invalid #lc-manifest blocks and oversized files', () => {
    expect(() => parseAndValidateLcAppHtml('<html><body>No manifest</body></html>')).toThrowError(
      ProtocolError,
    );

    const dup = `<html>
      <script type="application/json" id="lc-manifest">{}</script>
      <script id="lc-manifest" type="application/json">{}</script>
    </html>`;
    expect(() => parseAndValidateLcAppHtml(dup)).toThrowError(ProtocolError);

    const badSchema = wrapLcApp(JSON.stringify({ schemaVersion: 1, appId: 'BAD ID!!' }), '<p/>');
    expect(() => parseAndValidateLcAppHtml(badSchema)).toThrowError(ProtocolError);

    const validSmall = wrapLcApp(
      JSON.stringify({
        schemaVersion: 1,
        appId: 'big-app',
        name: 'Big App',
        version: '1.0.0',
        description: 'Too large',
      }),
      `<p>${'a'.repeat(LCAPP_MAX_FILE_BYTES + 100)}</p>`,
    );
    expect(() => parseAndValidateLcAppHtml(validSmall)).toThrowError(ProtocolError);
  });

  it('blocks Node/Electron/ER:LC/local-IP access, external scripts, and unapproved domains', () => {
    const baseManifest = JSON.stringify({
      schemaVersion: 1,
      appId: 'safe-app',
      name: 'Safe App',
      version: '1.0.0',
      description: 'Test',
      approvedDomains: [],
    });

    const forbiddenPayloads = [
      '<script>const fs = require("fs");</script>',
      '<script>window.ipcRenderer.send("x")</script>',
      '<script>fetch("https://api.erlc.gg/v2/server")</script>',
      '<script>fetch("http://127.0.0.1:8080/secret")</script>',
      '<script>fetch("http://169.254.169.254/latest/meta-data")</script>',
      '<script src="https://evil.example.com/payload.js"></script>',
      '<iframe src="https://example.com"></iframe>',
      '<base href="https://evil.example.com/">',
    ];

    for (const body of forbiddenPayloads) {
      expect(() => parseAndValidateLcAppHtml(wrapLcApp(baseManifest, body))).toThrowError(
        ProtocolError,
      );
    }

    const unapprovedDomainHtml = wrapLcApp(
      JSON.stringify({
        schemaVersion: 1,
        appId: 'net-app',
        name: 'Net App',
        version: '1.0.0',
        description: 'Needs domain',
        permissions: ['network.approved'],
        approvedDomains: ['unapproved.example.net'],
      }),
      '<p>Hello</p>',
    );
    expect(() =>
      parseAndValidateLcAppHtml(unapprovedDomainHtml, {
        hostApprovedDomains: ['api.example.com'],
      }),
    ).toThrowError(ProtocolError);

    try {
      parseAndValidateLcAppHtml(unapprovedDomainHtml, {
        hostApprovedDomains: ['api.example.com'],
      });
    } catch (err) {
      expect((err as ProtocolError).code).toBe(ErrorCode.E_SSRF_BLOCKED);
    }
  });
});
