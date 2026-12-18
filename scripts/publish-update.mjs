/* global fetch */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const RENDERER_OUT = path.join(REPO_ROOT, 'apps', 'phone', 'out', 'renderer');
const RELEASE_DIR = path.join(REPO_ROOT, 'dist', 'release');
const CLOUD_CONFIG_PATH = path.join(REPO_ROOT, 'assets', 'cloud-config.json');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token || !token.startsWith('--')) continue;
    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      args[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
    } else {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[token.slice(2)] = next;
        i += 1;
      } else {
        args[token.slice(2)] = 'true';
      }
    }
  }
  return args;
}

function collectFiles(rootDir, curDir = rootDir, out = {}) {
  const entries = fs.readdirSync(curDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(curDir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(rootDir, full, out);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, full).split(path.sep).join('/');
      out[rel] = fs.readFileSync(full).toString('base64');
    }
  }
  return out;
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const version = (args.version || 'iOS 27.1').trim();
  const buildNumber = (args.build || '27B100').trim();
  const releaseId = (
    args['release-id'] ||
    `${version.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '')}-${buildNumber.toLowerCase()}`
  ).slice(0, 64);
  const title = (args.title || `${version} Companion Update`).trim();
  const releaseNotes = (
    args.notes ||
    'Includes updated Liberty Connect Phone shell, performance improvements, and bug fixes.'
  ).trim();

  fs.mkdirSync(RELEASE_DIR, { recursive: true });

  let bundleSha256 = null;
  let sizeLabel = (args['size-label'] || '12.4 MB').trim();
  const bundlePath = path.join(RELEASE_DIR, 'phone-ota-bundle.json');

  if (fs.existsSync(RENDERER_OUT)) {
    const files = collectFiles(RENDERER_OUT);
    const bundleJson = JSON.stringify({ schemaVersion: 1, files });
    fs.writeFileSync(bundlePath, bundleJson, 'utf8');
    bundleSha256 = createHash('sha256').update(bundleJson, 'utf8').digest('hex');
    sizeLabel = formatSize(Buffer.byteLength(bundleJson, 'utf8'));
    console.log(
      `Packed ${Object.keys(files).length} renderer files into ${bundlePath} (${sizeLabel}, sha256=${bundleSha256})`,
    );
  } else {
    console.log(
      `Note: ${RENDERER_OUT} not found; writing metadata-only manifest. Run "npm run build:apps" first to pack an OTA bundle.`,
    );
  }

  const bundleUrl = args['bundle-url'] ? String(args['bundle-url']).trim() : null;
  if (bundleUrl && !bundleUrl.startsWith('https://')) {
    throw new Error('--bundle-url must start with https://');
  }

  const manifest = {
    releaseId,
    version,
    buildNumber,
    title,
    releaseNotes,
    sizeLabel,
    ...(bundleUrl ? { bundleUrl } : {}),
    ...(bundleSha256 ? { bundleSha256 } : {}),
    publishedBy: (args['published-by'] || 'Liberty Connect').trim(),
    publishedAt: Date.now(),
  };

  const manifestPath = path.join(RELEASE_DIR, 'update-manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${manifestPath}`);

  let databaseUrl = args['database-url'] ? String(args['database-url']).trim() : '';
  if (!databaseUrl && fs.existsSync(CLOUD_CONFIG_PATH)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(CLOUD_CONFIG_PATH, 'utf8'));
      if (typeof cfg.databaseURL === 'string' && cfg.databaseURL.startsWith('https://')) {
        databaseUrl = cfg.databaseURL.trim();
      }
    } catch {
      // Ignore malformed cloud-config.json
    }
  }

  const authToken = (
    args['auth-token'] ||
    process.env.FIREBASE_DB_SECRET ||
    process.env.FIREBASE_ID_TOKEN ||
    ''
  ).trim();

  if (databaseUrl && authToken) {
    const cleanDb = databaseUrl.replace(/\/+$/, '');
    const targetUrl = `${cleanDb}/global/softwareUpdates/latest.json?auth=${encodeURIComponent(authToken)}`;
    const res = await fetch(targetUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(manifest),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Failed to publish update manifest to RTDB (${res.status}): ${body}`);
    }
    console.log(`Published update ${version} (${releaseId}) to ${cleanDb}/global/softwareUpdates/latest`);
  } else {
    console.log(
      'Skipped RTDB push (provide --database-url and --auth-token / FIREBASE_DB_SECRET to push directly to all Hosts, or import dist/release/update-manifest.json in Host Studio).',
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
