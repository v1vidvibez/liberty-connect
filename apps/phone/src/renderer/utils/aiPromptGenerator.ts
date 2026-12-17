import type { CustomAppPermission } from '@liberty-connect/protocol';

export interface PromptGeneratorInput {
  idea: string;
  appName?: string;
  permissions: CustomAppPermission[];
  approvedDomains?: string[];
}

export function generateLcAppAiPrompt(input: PromptGeneratorInput): string {
  const name = input.appName?.trim() || 'Liberty Mini-App';
  const appIdSlug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'liberty-mini-app';
  const permsJson = JSON.stringify(input.permissions);
  const domainsJson = JSON.stringify(input.approvedDomains ?? []);

  return [
    'Build a single self-contained `.lcapp.html` file for Liberty Connect (maximum 128 KB).',
    `App Name: ${name}`,
    `Requested Behavior: ${input.idea.trim()}`,
    '',
    'REQUIREMENTS:',
    '1. Output ONLY one complete HTML5 document (no external CDN scripts, styles, fonts, or images).',
    '2. Include exactly ONE manifest block inside <body>:',
    '<script type="application/json" id="lc-manifest">',
    JSON.stringify(
      {
        schemaVersion: 1,
        appId: appIdSlug,
        name,
        version: '1.0.0',
        author: 'Community',
        description: input.idea.trim().slice(0, 180) || 'Custom Liberty Connect mini-app',
        permissions: JSON.parse(permsJson),
        approvedDomains: JSON.parse(domainsJson),
        storageQuotaBytes: 65536,
      },
      null,
      2,
    ),
    '</script>',
    '3. Security & Sandbox Rules (enforced by Liberty Connect):',
    '   - Runs inside <iframe sandbox="allow-scripts"> (NO allow-same-origin) with strict CSP.',
    '   - NEVER use require(), ipcRenderer, contextBridge, nodeIntegration, child_process, process.env, file://, <iframe>, <base>, external <script src>, official ER:LC API endpoints, server API keys, or local/private IP URLs (127.0.0.1, localhost, 10.x, 192.168.x, 169.254.x).',
    '4. Style with clean inline <style> using CSS variables (--bg: #080e18, --surface: #121c2d, --text: #f1f5fb, --accent: #3b82f6) and responsive layout.',
    '5. If using storage.local permission, persist via window.parent.postMessage({ type: "lc:app:storage:set", key, value }, "*").',
  ].join('\n');
}
