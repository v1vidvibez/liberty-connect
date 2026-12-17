import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as asar from '@electron/asar';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const DIST_BUILD = path.join(REPO_ROOT, 'dist', 'build');
const DIST_RELEASE = path.join(REPO_ROOT, 'dist', 'release');

const CLIENT_FORBIDDEN_MARKERS = [
  '__LC_HOST_ONLY__',
  'api.erlc.gg',
  'api.policeroleplay.community',
  'Server-Key',
  'HostController',
  'ErlcApiV2Client',
  'electron-updater',
  'autoUpdater',
  'Software Update',
];

const HOST_FORBIDDEN_MARKERS = ['electron-updater', 'autoUpdater', 'Software Update'];
const HOST_REQUIRED_MARKERS = ['__LC_HOST_ONLY__', 'api.erlc.gg'];

function collectTextFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTextFiles(full));
    } else if (/\.(js|cjs|mjs|html|css|json|svg)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function assertPeHeader(exePath, requireX64) {
  const buf = fs.readFileSync(exePath);
  if (buf.length < 1024 * 1024) {
    throw new Error(`${exePath} unexpectedly small (${buf.length} bytes).`);
  }
  if (buf[0] !== 0x4d || buf[1] !== 0x5a) {
    throw new Error(`${exePath} missing MZ DOS header.`);
  }
  const peOffset = buf.readUInt32LE(0x3c);
  if (buf.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    throw new Error(`${exePath} missing PE signature.`);
  }
  const machine = buf.readUInt16LE(peOffset + 4);
  if (requireX64 && machine !== 0x8664) {
    throw new Error(`${exePath} PE machine 0x${machine.toString(16)} is not x64 (0x8664).`);
  }
  return machine;
}

function sha256File(filePath) {
  const hash = createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-asar-audit-'));
  const targets = [
    { appId: 'host', exeName: 'LibertyConnect-Host.exe', isHost: true },
    { appId: 'phone', exeName: 'LibertyConnect-Phone.exe', isHost: false },
    { appId: 'tablet', exeName: 'LibertyConnect-Tablet.exe', isHost: false },
  ];

  try {
    const shaManifestPath = path.join(DIST_RELEASE, 'SHA256SUMS.txt');
    if (!fs.existsSync(shaManifestPath)) {
      throw new Error(`Missing SHA256SUMS.txt at ${shaManifestPath}`);
    }
    const shaLines = fs
      .readFileSync(shaManifestPath, 'utf8')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);

    const expectedDigests = new Map();
    for (const line of shaLines) {
      const match = /^([0-9a-f]{64})\s{2}(.+)$/.exec(line);
      if (!match) throw new Error(`Malformed SHA256SUMS.txt line: ${line}`);
      expectedDigests.set(match[2], match[1]);
    }

    for (const target of targets) {
      const asarPath = path.join(DIST_BUILD, target.appId, 'win-unpacked', 'resources', 'app.asar');
      if (!fs.existsSync(asarPath)) {
        throw new Error(`Missing ASAR for ${target.appId} at ${asarPath}`);
      }

      const rawEntries = asar.listPackage(asarPath);
      const entries = rawEntries.map((e) => e.replace(/\\/g, '/').replace(/^\/+/, ''));
      if (entries.some((e) => e.includes('node_modules'))) {
        throw new Error(`${target.appId} ASAR unexpectedly contains node_modules entries.`);
      }
      for (const reqFile of ['out/main/index.js', 'out/preload/index.cjs', 'out/renderer/index.html']) {
        if (!entries.includes(reqFile)) {
          throw new Error(`${target.appId} ASAR missing required file ${reqFile}`);
        }
      }

      const extractDir = path.join(tempRoot, target.appId);
      asar.extractAll(asarPath, extractDir);
      const files = collectTextFiles(extractDir);
      const combinedContent = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

      const forbidden = target.isHost ? HOST_FORBIDDEN_MARKERS : CLIENT_FORBIDDEN_MARKERS;
      for (const marker of forbidden) {
        if (combinedContent.includes(marker)) {
          throw new Error(
            `Isolation failure: ${target.appId} ASAR contains forbidden marker "${marker}"`,
          );
        }
      }

      if (target.isHost) {
        for (const reqMarker of HOST_REQUIRED_MARKERS) {
          if (!combinedContent.includes(reqMarker)) {
            throw new Error(`Host ASAR missing expected marker "${reqMarker}"`);
          }
        }
      }

      const unpackedExePath = path.join(DIST_BUILD, target.appId, 'win-unpacked', target.exeName);
      if (!fs.existsSync(unpackedExePath)) {
        throw new Error(`Missing unpacked x64 binary ${unpackedExePath}`);
      }
      assertPeHeader(unpackedExePath, true);

      const exePath = path.join(DIST_RELEASE, target.exeName);
      if (!fs.existsSync(exePath)) {
        throw new Error(`Missing portable executable ${exePath}`);
      }
      assertPeHeader(exePath, false);
      const actualSha = sha256File(exePath);
      const expectedSha = expectedDigests.get(target.exeName);
      if (!expectedSha || actualSha !== expectedSha) {
        throw new Error(
          `SHA-256 mismatch for ${target.exeName}: expected ${expectedSha}, got ${actualSha}`,
        );
      }

      console.log(
        `[PASS] ${target.exeName}: ASAR isolated (${entries.length} entries, zero node_modules), unpacked x64 PE (0x8664) + portable PE verified, size=${fs.statSync(exePath).size} bytes, SHA-256=${actualSha}`,
      );
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main();
