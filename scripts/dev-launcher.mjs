import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const APPS = {
  phone: { label: 'Phone', pkg: '@liberty-connect/phone', editDir: 'apps/phone/src/renderer/duo' },
  host: { label: 'Host', pkg: '@liberty-connect/host', editDir: 'apps/host/src/renderer' },
  tablet: { label: 'Tablet', pkg: '@liberty-connect/tablet', editDir: 'apps/tablet/src/renderer' },
};

/** @type {Record<string, { proc: import('node:child_process').ChildProcess | null; running: boolean; logs: string[] }>} */
const state = {
  phone: { proc: null, running: false, logs: [] },
  host: { proc: null, running: false, logs: [] },
  tablet: { proc: null, running: false, logs: [] },
  build: { proc: null, running: false, logs: [] },
};

const ANSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

function pushLog(key, chunk) {
  const lines = String(chunk)
    .replace(ANSI_RE, '')
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => l.length > 0);
  const entry = state[key];
  entry.logs.push(...lines);
  if (entry.logs.length > 80) {
    entry.logs.splice(0, entry.logs.length - 80);
  }
}

function killTree(proc) {
  if (!proc || !proc.pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { stdio: 'ignore' });
  } else {
    proc.kill('SIGTERM');
  }
}

function startDev(appKey) {
  const app = APPS[appKey];
  if (!app) return { ok: false, error: 'Unknown app' };
  const entry = state[appKey];
  if (entry.running && entry.proc) return { ok: true, alreadyRunning: true };

  entry.logs = [`Starting ${app.label} in live dev mode...`];
  const proc = spawn('npm', ['run', 'dev', '-w', app.pkg], {
    cwd: repoRoot,
    shell: process.platform === 'win32',
    env: { ...process.env },
  });
  entry.proc = proc;
  entry.running = true;

  proc.stdout?.on('data', (d) => pushLog(appKey, d));
  proc.stderr?.on('data', (d) => pushLog(appKey, d));
  proc.on('exit', (code) => {
    pushLog(appKey, `${app.label} stopped (exit ${code ?? 'null'}).`);
    entry.proc = null;
    entry.running = false;
  });
  return { ok: true };
}

function stopDev(appKey) {
  const entry = state[appKey];
  if (!entry) return { ok: false, error: 'Unknown app' };
  if (entry.proc) {
    killTree(entry.proc);
    entry.proc = null;
  }
  entry.running = false;
  return { ok: true };
}

function runTask(task) {
  if (state.build.running) return { ok: false, error: 'A build task is already running.' };
  const args =
    task === 'build:phone'
      ? ['run', 'build', '-w', '@liberty-connect/phone']
      : task === 'package:all'
        ? ['run', 'package:all']
        : null;
  if (!args) return { ok: false, error: 'Unknown task' };

  state.build.logs = [`Running npm ${args.join(' ')}...`];
  const proc = spawn('npm', args, {
    cwd: repoRoot,
    shell: process.platform === 'win32',
    env: { ...process.env },
  });
  state.build.proc = proc;
  state.build.running = true;
  proc.stdout?.on('data', (d) => pushLog('build', d));
  proc.stderr?.on('data', (d) => pushLog('build', d));
  proc.on('exit', (code) => {
    pushLog('build', `Task finished (exit ${code ?? 'null'}).`);
    state.build.proc = null;
    state.build.running = false;
  });
  return { ok: true };
}

function runCommandAsync(cmd, args) {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, {
      cwd: repoRoot,
      shell: process.platform === 'win32',
      env: { ...process.env },
    });
    state.build.proc = proc;
    proc.stdout?.on('data', (d) => pushLog('build', d));
    proc.stderr?.on('data', (d) => pushLog('build', d));
    proc.on('exit', (code) => {
      state.build.proc = null;
      resolve(code ?? 1);
    });
  });
}

async function runUpdateBuild(payload) {
  if (state.build.running) return;
  state.build.running = true;
  const version = String(payload.version || 'iOS 27.1').trim() || 'iOS 27.1';
  const build = String(payload.build || '27B100').trim() || '27B100';
  const title = String(payload.title || `${version} Companion Update`).trim();
  const notes = String(payload.description || '').trim();
  const uploadGh = payload.uploadGh !== false;
  const releaseId = `${version
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
    .replace(/^-|-$/g, '')}-${build.toLowerCase()}`.slice(0, 64);

  state.build.logs = [`Starting update build: ${version} (${build}) — "${title}"`];
  try {
    pushLog('build', '1/3 Building Phone app...');
    const buildCode = await runCommandAsync('npm', ['run', 'build', '-w', '@liberty-connect/phone']);
    if (buildCode !== 0) {
      pushLog('build', `Phone build failed with code ${buildCode}.`);
      return;
    }

    pushLog('build', '2/3 Packing OTA bundle & update manifest...');
    const pubArgs = [
      'scripts/publish-update.mjs',
      '--version',
      version,
      '--build',
      build,
      '--release-id',
      releaseId,
      '--title',
      title,
      '--notes',
      notes,
    ];
    let code = await runCommandAsync('node', pubArgs);
    if (code !== 0) {
      pushLog('build', `publish-update failed with code ${code}.`);
      return;
    }

    const bundlePath = path.join(repoRoot, 'dist', 'release', 'phone-ota-bundle.json');
    const manifestPath = path.join(repoRoot, 'dist', 'release', 'update-manifest.json');
    if (uploadGh && fs.existsSync(bundlePath)) {
      const tag = `ota-${releaseId}`;
      pushLog('build', `3/3 Uploading OTA bundle to GitHub Release (${tag})...`);
      const viewCode = await runCommandAsync('gh', ['release', 'view', tag]);
      if (viewCode === 0) {
        await runCommandAsync('gh', ['release', 'upload', tag, bundlePath, '--clobber']);
      } else {
        await runCommandAsync('gh', [
          'release',
          'create',
          tag,
          bundlePath,
          '--title',
          `${version} (${build}) OTA`,
          '--notes',
          notes || title,
        ]);
      }
      const bundleUrl = `https://github.com/v1vidvibez/liberty-connect/releases/download/${tag}/phone-ota-bundle.json`;
      code = await runCommandAsync('node', [...pubArgs, '--bundle-url', bundleUrl]);
      if (code === 0) {
        await runCommandAsync('gh', ['release', 'upload', tag, manifestPath, '--clobber']);
        pushLog('build', `OTA bundle URL: ${bundleUrl}`);
      }
    }
    pushLog('build', 'Update build complete! Manifest saved to dist/release/update-manifest.json.');
  } finally {
    state.build.proc = null;
    state.build.running = false;
  }
}

function openFolder(relPath) {
  const target = path.resolve(repoRoot, relPath);
  if (!target.startsWith(repoRoot)) return;
  if (process.platform === 'win32') {
    spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref();
  }
}

const HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Liberty Connect Dev Launcher</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; padding: 24px; background: #111216; color: #f3f4f6; }
    h1 { margin: 0 0 6px; font-size: 20px; }
    p { margin: 0 0 18px; color: #9ca3af; font-size: 13px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .card { background: #1b1d24; border: 1px solid #2b2e39; border-radius: 10px; padding: 14px; }
    .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .name { font-weight: 600; font-size: 15px; }
    .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #2b2e39; color: #9ca3af; }
    .badge.on { background: #14532d; color: #86efac; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; }
    button { border: 0; border-radius: 7px; padding: 8px 12px; font-size: 13px; font-weight: 600; cursor: pointer; background: #2563eb; color: #fff; }
    button:hover { background: #1d4ed8; }
    button.stop { background: #dc2626; }
    button.stop:hover { background: #b91c1c; }
    button.sec { background: #2b2e39; color: #e5e7eb; }
    button.sec:hover { background: #374151; }
    button:disabled { opacity: 0.45; cursor: default; }
    .logs { background: #0b0c10; border: 1px solid #2b2e39; border-radius: 8px; padding: 10px; height: 220px; overflow: auto; font-family: ui-monospace, monospace; font-size: 12px; white-space: pre-wrap; color: #d1d5db; }
    .bar { display: flex; gap: 8px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
    .upd-card { background: #1b1d24; border: 1px solid #2b2e39; border-radius: 10px; padding: 14px; margin-bottom: 16px; }
    .upd-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-bottom: 10px; }
    .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; }
    .field label { font-size: 12px; color: #9ca3af; font-weight: 600; }
    .field input, .field textarea { background: #0b0c10; border: 1px solid #2b2e39; border-radius: 7px; padding: 8px 10px; color: #f3f4f6; font-size: 13px; }
    .field textarea { min-height: 64px; resize: vertical; }
    .chk { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #d1d5db; margin-bottom: 10px; }
  </style>
</head>
<body>
  <h1>Liberty Connect Dev Launcher</h1>
  <p>Click Open to launch an app in live dev mode (edits auto-reload). Phone takes ~15s on first start while compiling styles, then updates instantly.</p>

  <div class="grid">
    <div class="card">
      <div class="top"><span class="name">Phone</span><span id="badge-phone" class="badge">Stopped</span></div>
      <div class="row">
        <button onclick="act('/api/start/phone')">Open Phone</button>
        <button class="stop" onclick="act('/api/stop/phone')">Stop</button>
        <button class="sec" onclick="act('/api/folder/phone')">Edit Folder</button>
      </div>
    </div>
    <div class="card">
      <div class="top"><span class="name">Host</span><span id="badge-host" class="badge">Stopped</span></div>
      <div class="row">
        <button onclick="act('/api/start/host')">Open Host</button>
        <button class="stop" onclick="act('/api/stop/host')">Stop</button>
        <button class="sec" onclick="act('/api/folder/host')">Edit Folder</button>
      </div>
    </div>
    <div class="card">
      <div class="top"><span class="name">Tablet</span><span id="badge-tablet" class="badge">Stopped</span></div>
      <div class="row">
        <button onclick="act('/api/start/tablet')">Open Tablet</button>
        <button class="stop" onclick="act('/api/stop/tablet')">Stop</button>
        <button class="sec" onclick="act('/api/folder/tablet')">Edit Folder</button>
      </div>
    </div>
  </div>

  <div class="bar">
    <button class="sec" id="btn-build" onclick="act('/api/task/build:phone')">Build Phone</button>
    <button class="sec" id="btn-pkg" onclick="act('/api/task/package:all')">Package All EXEs</button>
    <button class="sec" onclick="act('/api/folder/release')">Open Release Folder</button>
    <span id="build-status" style="font-size:12px;color:#9ca3af"></span>
  </div>

  <div class="upd-card">
    <div class="top"><span class="name">Update</span><span class="badge">OTA Release Builder</span></div>
    <div class="upd-grid">
      <div class="field">
        <label for="upd-ver">Version</label>
        <input id="upd-ver" value="iOS 27.1" />
      </div>
      <div class="field">
        <label for="upd-bld">Build</label>
        <input id="upd-bld" value="27B100" />
      </div>
      <div class="field">
        <label for="upd-title">Title</label>
        <input id="upd-title" value="Liberty Connect Phone Update" />
      </div>
    </div>
    <div class="field">
      <label for="upd-desc">Description</label>
      <textarea id="upd-desc">Performance, UI polish, and security improvements.</textarea>
    </div>
    <label class="chk">
      <input type="checkbox" id="upd-gh" checked />
      Automatically upload OTA bundle to GitHub Release (so Hosts &amp; Phones can download it)
    </label>
    <div class="row">
      <button id="btn-upd-build" onclick="buildUpdate()">Build &amp; Publish Update</button>
    </div>
  </div>

  <div id="logs" class="logs">Ready. Click "Open Phone" to launch live dev mode.</div>

  <script>
    async function act(url) {
      await fetch(url, { method: 'POST' });
      refresh();
    }
    async function buildUpdate() {
      await fetch('/api/update/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: document.getElementById('upd-ver').value,
          build: document.getElementById('upd-bld').value,
          title: document.getElementById('upd-title').value,
          description: document.getElementById('upd-desc').value,
          uploadGh: document.getElementById('upd-gh').checked,
        }),
      });
      refresh();
    }
    async function refresh() {
      const res = await fetch('/api/status');
      const data = await res.json();
      for (const k of ['phone', 'host', 'tablet']) {
        const el = document.getElementById('badge-' + k);
        el.textContent = data[k].running ? 'Running' : 'Stopped';
        el.className = 'badge' + (data[k].running ? ' on' : '');
      }
      document.getElementById('btn-build').disabled = data.build.running;
      document.getElementById('btn-pkg').disabled = data.build.running;
      document.getElementById('btn-upd-build').disabled = data.build.running;
      document.getElementById('build-status').textContent = data.build.running ? 'Building...' : '';
      const combined = [
        ...data.phone.logs.map((l) => '[Phone] ' + l),
        ...data.host.logs.map((l) => '[Host] ' + l),
        ...data.tablet.logs.map((l) => '[Tablet] ' + l),
        ...data.build.logs.map((l) => '[Build] ' + l),
      ];
      if (combined.length) {
        const box = document.getElementById('logs');
        box.textContent = combined.slice(-80).join('\\n');
        box.scrollTop = box.scrollHeight;
      }
    }
    setInterval(refresh, 1000);
    refresh();
  </script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (req.method === 'GET' && url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML);
    return;
  }
  if (req.method === 'GET' && url === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        phone: { running: state.phone.running, logs: state.phone.logs },
        host: { running: state.host.running, logs: state.host.logs },
        tablet: { running: state.tablet.running, logs: state.tablet.logs },
        build: { running: state.build.running, logs: state.build.logs },
      }),
    );
    return;
  }
  if (req.method === 'POST') {
    if (url === '/api/update/build') {
      let body = '';
      req.on('data', (chunk) => {
        body += String(chunk);
      });
      req.on('end', () => {
        let result = { ok: false };
        if (!state.build.running) {
          try {
            const parsed = JSON.parse(body || '{}');
            void runUpdateBuild(parsed);
            result = { ok: true };
          } catch {
            result = { ok: false };
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      });
      return;
    }
    let result = { ok: false };
    if (url.startsWith('/api/start/')) result = startDev(url.slice('/api/start/'.length));
    else if (url.startsWith('/api/stop/')) result = stopDev(url.slice('/api/stop/'.length));
    else if (url.startsWith('/api/task/')) result = runTask(url.slice('/api/task/'.length));
    else if (url === '/api/folder/phone') {
      openFolder(APPS.phone.editDir);
      result = { ok: true };
    } else if (url === '/api/folder/host') {
      openFolder(APPS.host.editDir);
      result = { ok: true };
    } else if (url === '/api/folder/tablet') {
      openFolder(APPS.tablet.editDir);
      result = { ok: true };
    } else if (url === '/api/folder/release') {
      openFolder('dist/release');
      result = { ok: true };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

server.listen(43123, '127.0.0.1', () => {
  const addr = `http://127.0.0.1:43123`;
  console.log(`Liberty Connect Dev Launcher running at ${addr}`);
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', '', addr], { detached: true, stdio: 'ignore' }).unref();
  }
});

function cleanup() {
  stopDev('phone');
  stopDev('host');
  stopDev('tablet');
  if (state.build.proc) killTree(state.build.proc);
  process.exit(0);
}
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
