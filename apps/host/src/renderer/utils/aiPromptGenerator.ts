import type { CustomAppPermission } from '@liberty-connect/protocol';

export interface AppIconColorPreset {
  id: string;
  label: string;
  hex: string;
  hexDark: string;
}

export const APP_ICON_COLORS: readonly AppIconColorPreset[] = [
  { id: 'cobalt', label: 'Cobalt Blue', hex: '#0A84FF', hexDark: '#0047B3' },
  { id: 'emerald', label: 'Emerald', hex: '#10B981', hexDark: '#047857' },
  { id: 'amber', label: 'Tactical Amber', hex: '#F59E0B', hexDark: '#B45309' },
  { id: 'crimson', label: 'Emergency Red', hex: '#EF4444', hexDark: '#B91C1C' },
  { id: 'indigo', label: 'Royal Indigo', hex: '#6366F1', hexDark: '#3730A3' },
  { id: 'cyan', label: 'Cyber Cyan', hex: '#06B6D4', hexDark: '#0E7490' },
  { id: 'rose', label: 'Coral Rose', hex: '#F43F5E', hexDark: '#BE123C' },
] as const;

export const APP_ICON_GLYPHS: readonly string[] = [
  '📋',
  '🚓',
  '🚒',
  '🩺',
  '📻',
  '💵',
  '🗺️',
  '⭐',
] as const;

export interface PromptGeneratorInput {
  appName: string;
  idea: string;
  iconColor: string;
  iconGlyph: string;
  permissions: CustomAppPermission[];
  approvedDomains?: string[];
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHexColor(raw: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(raw.trim()) ? raw.trim() : '#0A84FF';
}

export function slugifyAppId(appName: string): string {
  const cleaned = appName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned.length >= 3 ? cleaned : 'liberty-custom-app';
}

export function buildCustomAppIconSvg(iconColor: string, iconGlyph: string): string {
  const safeColor = sanitizeHexColor(iconColor);
  const preset = APP_ICON_COLORS.find((c) => c.hex.toLowerCase() === safeColor.toLowerCase());
  const darkColor = preset?.hexDark ?? '#0F172A';
  const safeGlyph = escapeXml((iconGlyph.trim() || '⭐').slice(0, 4));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${safeColor}"/><stop offset="100%" stop-color="${darkColor}"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><text x="32" y="42" text-anchor="middle" font-size="30">${safeGlyph}</text></svg>`;
}

export function generateLcAppAiPrompt(input: PromptGeneratorInput): string {
  const name = input.appName.trim() || 'Liberty Custom App';
  const idea = input.idea.trim() || 'A helpful companion tool for roleplay players.';
  const appId = slugifyAppId(name);
  const safeColor = sanitizeHexColor(input.iconColor);
  const safeGlyph = (input.iconGlyph.trim() || '⭐').slice(0, 4);
  const iconSvg = buildCustomAppIconSvg(safeColor, safeGlyph);

  const manifestObj = {
    schemaVersion: 1,
    appId,
    name,
    version: '1.0.0',
    author: 'Server Owner',
    description: idea.slice(0, 200),
    permissions: input.permissions,
    approvedDomains: input.approvedDomains ?? [],
    storageQuotaBytes: input.permissions.includes('storage.local') ? 65536 : 0,
    iconSvg,
  };

  return [
    'Build a single self-contained `.lcapp.html` file for Liberty Connect Phone (maximum 128 KB).',
    `App Name: ${name}`,
    `Icon Theme: ${safeColor} (${safeGlyph})`,
    `App Idea: ${idea}`,
    '',
    'REQUIREMENTS:',
    '1. Output ONLY one complete HTML5 document (zero external CDN scripts, stylesheets, fonts, or remote images).',
    '2. Include exactly ONE manifest block inside <body> with id="lc-manifest":',
    '<script type="application/json" id="lc-manifest">',
    JSON.stringify(manifestObj, null, 2),
    '</script>',
    '3. Security & Sandbox Rules (strictly enforced by Liberty Connect):',
    '   - Runs inside <iframe sandbox="allow-scripts"> (NO allow-same-origin) with strict Content-Security-Policy.',
    '   - NEVER use require(), ipcRenderer, contextBridge, nodeIntegration, child_process, process.env, file://, <iframe>, <base>, external <script src>, external <link href>, ER:LC API URLs, server keys, or localhost/private IP URLs.',
    `4. Style cleanly for a mobile phone viewport (~390px wide) using inline <style> with accent color ${safeColor}, crisp dark surfaces (#0b111b / #121a28), high-contrast typography, and touch-friendly buttons.`,
    input.permissions.includes('storage.local')
      ? '5. Save user state via window.parent.postMessage({ type: "lc:app:storage:set", key, value }, "*") (and keep an in-memory fallback so preview works instantly).'
      : '5. Keep all state in memory with no network or storage calls required.',
  ].join('\n');
}

export function buildStarterLcAppHtml(input: PromptGeneratorInput): string {
  const name = input.appName.trim() || 'Patrol Checklist';
  const idea = input.idea.trim() || 'Track shift tasks and quick notes on your phone.';
  const appId = slugifyAppId(name);
  const safeColor = sanitizeHexColor(input.iconColor);
  const safeGlyph = (input.iconGlyph.trim() || '📋').slice(0, 4);
  const iconSvg = buildCustomAppIconSvg(safeColor, safeGlyph);

  const manifest = {
    schemaVersion: 1,
    appId,
    name,
    version: '1.0.0',
    author: 'Server Owner',
    description: idea.slice(0, 200),
    permissions: input.permissions,
    approvedDomains: input.approvedDomains ?? [],
    storageQuotaBytes: input.permissions.includes('storage.local') ? 65536 : 0,
    iconSvg,
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeXml(name)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: #0b111b;
      color: #f1f5f9;
    }
    .hdr {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    .icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      background: ${safeColor};
      display: grid;
      place-items: center;
      font-size: 20px;
    }
    h1 { margin: 0; font-size: 18px; }
    p { margin: 4px 0 0; font-size: 12px; color: #94a3b8; }
    .card {
      background: #141e30;
      border: 1px solid #26354d;
      border-radius: 14px;
      padding: 12px;
      margin-bottom: 12px;
    }
    .row { display: flex; gap: 8px; }
    input {
      flex: 1;
      padding: 9px 10px;
      border-radius: 10px;
      border: 1px solid #334155;
      background: #0b111b;
      color: #f8fafc;
      font: inherit;
    }
    button {
      padding: 9px 14px;
      border: 0;
      border-radius: 10px;
      background: ${safeColor};
      color: #fff;
      font-weight: 600;
      cursor: pointer;
    }
    ul { list-style: none; padding: 0; margin: 10px 0 0; display: grid; gap: 6px; }
    li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #0f172a;
      padding: 8px 10px;
      border-radius: 10px;
      font-size: 13px;
    }
    li.done { opacity: 0.55; text-decoration: line-through; }
  </style>
</head>
<body>
  <script type="application/json" id="lc-manifest">
${JSON.stringify(manifest, null, 2)}
  </script>
  <div class="hdr">
    <div class="icon">${escapeXml(safeGlyph)}</div>
    <div>
      <h1>${escapeXml(name)}</h1>
      <p>${escapeXml(idea.slice(0, 90))}</p>
    </div>
  </div>
  <div class="card">
    <div class="row">
      <input id="item-input" placeholder="Add an entry..." />
      <button id="add-btn" type="button">Add</button>
    </div>
    <ul id="list"></ul>
  </div>
  <script>
    const items = ['Radio check', 'Equipment inspection'];
    const listEl = document.getElementById('list');
    const inputEl = document.getElementById('item-input');
    const addBtn = document.getElementById('add-btn');
    function render() {
      listEl.innerHTML = '';
      items.forEach((text, idx) => {
        const li = document.createElement('li');
        li.textContent = text;
        li.onclick = () => { li.classList.toggle('done'); };
        listEl.appendChild(li);
      });
    }
    addBtn.onclick = () => {
      const val = inputEl.value.trim();
      if (!val) return;
      items.unshift(val);
      inputEl.value = '';
      render();
      if (window.parent) {
        window.parent.postMessage({ type: 'lc:app:storage:set', key: 'items', value: JSON.stringify(items) }, '*');
      }
    };
    render();
  </script>
</body>
</html>`;
}
