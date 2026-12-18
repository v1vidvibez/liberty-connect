import { app, BrowserWindow, dialog, ipcMain, protocol, safeStorage, session } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { MapGuideSchema } from '@liberty-connect/map-core';
import {
  AccountStatusSchema,
  AgencyTypeSchema,
  ClientAssignableRoleSchema,
  LCAPP_CSP,
  PROTOCOL_VERSION,
  ServerConfigSchema,
  SharedCloudConfigSchema,
  SoftwareUpdateReleaseSchema,
  parseAndValidateLcAppHtml,
} from '@liberty-connect/protocol';
import cloudConfigRaw from '../../../../assets/cloud-config.json';
import starterGuideRaw from '../../../../assets/map/starter-guide.json';
import { FirebaseConfigSchema, FirebaseHostAdapter } from './firebaseAdapter.js';
import { HostController, type HostAppSettings } from './hostController.js';
import { ERLC_API_V2_BASE_URL, HOST_ONLY_SENTINEL } from './hostOnlySentinel.js';
import { createElectronVault } from './vault.js';

const APP_ID = 'host' as const;
const PROFILE_DIR = 'Host';

const customUserData = process.env.LIBERTY_CONNECT_USER_DATA;
const resolvedUserData = customUserData
  ? path.resolve(customUserData)
  : path.join(app.getPath('appData'), 'LibertyConnect', PROFILE_DIR);
app.setPath('userData', resolvedUserData);

if (!process.env.ELECTRON_RENDERER_URL) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  }
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lcapp',
    privileges: {
      standard: true,
      secure: true,
    },
  },
]);

const CSP_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-src 'self' lcapp:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

const DEV_CSP_POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' lcapp:; connect-src 'self' data: blob: ws://localhost:* http://localhost:*; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

let mainWindow: BrowserWindow | null = null;
let controller: HostController | null = null;
const stagedPreviews = new Map<string, string>();

function getSettingsFilePath(): string {
  return path.join(resolvedUserData, 'host-settings.json');
}

function loadSettings(): Partial<HostAppSettings> {
  const filePath = getSettingsFilePath();
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<HostAppSettings>;
  } catch {
    return {};
  }
}

function saveSettings(settings: HostAppSettings): void {
  fs.mkdirSync(resolvedUserData, { recursive: true });
  fs.writeFileSync(getSettingsFilePath(), JSON.stringify(settings, null, 2), 'utf8');
}

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../icon.png'),
    path.resolve(__dirname, '../../../../assets/icons/host.png'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function createMainWindow(): void {
  const iconPath = resolveWindowIconPath();
  const win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 920,
    minHeight: 640,
    show: process.env.LIBERTY_CONNECT_HEADLESS !== '1',
    title: 'Liberty Connect Host',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedDev = process.env.ELECTRON_RENDERER_URL;
    if (allowedDev && targetUrl.startsWith(allowedDev)) {
      return;
    }
    if (!targetUrl.startsWith('file://')) {
      event.preventDefault();
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow = win;
}

const ConnectFirebaseInputSchema = z.object({
  config: FirebaseConfigSchema,
  authSecret: z.object({
    mode: z.enum(['anonymous', 'email_password']),
    email: z.string().optional(),
    password: z.string().optional(),
  }),
});

const CreateInviteInputSchema = z.object({
  username: z.string().trim().min(2).max(32),
  deviceType: z.enum(['phone', 'tablet', 'any']).default('any'),
  ttlMinutes: z.number().int().min(1).max(1440).default(10),
});

const SetUserRoleInputSchema = z.object({
  uid: z.string().min(1).max(128),
  overrideRole: ClientAssignableRoleSchema.nullable(),
});

const GrantWalletInputSchema = z.object({
  toUid: z.string().min(1).max(128),
  amount: z.number().int().positive().max(1_000_000),
  memo: z.string().max(200).default('Owner RP Grant'),
});

const CreateAccountInputSchema = z.object({
  username: z.string().trim().min(2).max(32),
  callsign: z.string().trim().max(32).optional(),
  badgeNumber: z.string().trim().max(24).optional(),
  agency: AgencyTypeSchema.optional(),
  walletBalance: z.number().int().min(0).max(1_000_000_000).optional(),
  status: AccountStatusSchema.optional(),
  notes: z.string().trim().max(500).optional(),
});

const UpdateAccountInputSchema = z.object({
  uid: z.string().min(1).max(128),
  username: z.string().trim().min(2).max(32).optional(),
  callsign: z.string().trim().max(32).optional(),
  badgeNumber: z.string().trim().max(24).optional(),
  agency: AgencyTypeSchema.optional(),
  walletBalance: z.number().int().min(0).max(1_000_000_000).optional(),
  status: AccountStatusSchema.optional(),
  notes: z.string().trim().max(500).optional(),
});

function registerHostIpc(host: HostController): void {
  ipcMain.handle('lc:getRuntimeInfo', () => ({
    appId: APP_ID,
    protocolVersion: PROTOCOL_VERSION,
    userDataPath: app.getPath('userData'),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    hostOnlyMarker: HOST_ONLY_SENTINEL,
    erlcApiBase: ERLC_API_V2_BASE_URL,
  }));

  ipcMain.handle('lc:host:getSnapshot', async () => host.getSnapshot());

  ipcMain.handle('lc:host:quickStartServer', async (_event, rawName: unknown) => {
    const serverName = z.string().trim().min(2).max(80).parse(rawName);
    const cloudCfg = SharedCloudConfigSchema.parse(cloudConfigRaw);
    return host.quickStartServer(serverName, cloudCfg);
  });

  ipcMain.handle('lc:host:connectFirebase', async (_event, raw: unknown) => {
    const parsed = ConnectFirebaseInputSchema.parse(raw);
    return host.connectFirebase(parsed.config, parsed.authSecret);
  });

  ipcMain.handle('lc:host:setServerKey', (_event, rawKey: unknown) => {
    const key = z.string().min(1).max(256).parse(rawKey);
    return host.setServerKey(key);
  });

  ipcMain.handle('lc:host:clearServerKey', () => host.clearServerKey());

  ipcMain.handle('lc:host:skipToStandalone', () => {
    host.skipToStandaloneMode();
    return { ok: true };
  });

  ipcMain.handle('lc:host:completeWizard', () => {
    host.completeWizard();
    return { ok: true };
  });

  ipcMain.handle('lc:host:testErlcConnection', async () => host.testErlcConnection());

  ipcMain.handle('lc:host:startPolling', () => {
    host.startPolling();
    return { ok: true };
  });

  ipcMain.handle('lc:host:stopPolling', () => {
    host.stopPolling();
    return { ok: true };
  });

  ipcMain.handle('lc:host:createAccount', async (_event, raw: unknown) => {
    const parsed = CreateAccountInputSchema.parse(raw);
    return host.createAccount({
      username: parsed.username,
      ...(parsed.callsign !== undefined ? { callsign: parsed.callsign } : {}),
      ...(parsed.badgeNumber !== undefined ? { badgeNumber: parsed.badgeNumber } : {}),
      ...(parsed.agency !== undefined ? { agency: parsed.agency } : {}),
      ...(parsed.walletBalance !== undefined ? { walletBalance: parsed.walletBalance } : {}),
      ...(parsed.status !== undefined ? { status: parsed.status } : {}),
      ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
    });
  });

  ipcMain.handle('lc:host:updateAccount', async (_event, raw: unknown) => {
    const parsed = UpdateAccountInputSchema.parse(raw);
    return host.updateAccount({
      uid: parsed.uid,
      ...(parsed.username !== undefined ? { username: parsed.username } : {}),
      ...(parsed.callsign !== undefined ? { callsign: parsed.callsign } : {}),
      ...(parsed.badgeNumber !== undefined ? { badgeNumber: parsed.badgeNumber } : {}),
      ...(parsed.agency !== undefined ? { agency: parsed.agency } : {}),
      ...(parsed.walletBalance !== undefined ? { walletBalance: parsed.walletBalance } : {}),
      ...(parsed.status !== undefined ? { status: parsed.status } : {}),
      ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
    });
  });

  ipcMain.handle('lc:host:deleteAccount', async (_event, rawUid: unknown) => {
    const uid = z.string().min(1).max(128).parse(rawUid);
    await host.deleteAccount(uid);
    return { ok: true };
  });

  ipcMain.handle('lc:host:createInvite', async (_event, raw: unknown) => {
    const parsed = CreateInviteInputSchema.parse(raw);
    return host.createInvite({
      username: parsed.username,
      deviceType: parsed.deviceType,
      ttlMs: parsed.ttlMinutes * 60_000,
    });
  });

  ipcMain.handle('lc:host:setUserRole', async (_event, raw: unknown) => {
    const parsed = SetUserRoleInputSchema.parse(raw);
    return host.setUserRoleOverride(parsed.uid, parsed.overrideRole);
  });

  ipcMain.handle('lc:host:revokeDevice', async (_event, rawUid: unknown) => {
    const uid = z.string().min(1).max(128).parse(rawUid);
    await host.revokeDevice(uid);
    return { ok: true };
  });

  ipcMain.handle('lc:host:grantWalletPoints', async (_event, raw: unknown) => {
    const parsed = GrantWalletInputSchema.parse(raw);
    return host.grantWalletPoints(parsed.toUid, parsed.amount, parsed.memo);
  });

  ipcMain.handle('lc:host:executeCommand', async (_event, rawCmd: unknown) => {
    const cmd = z.string().min(1).max(256).parse(rawCmd);
    return host.executeHostCommand(cmd);
  });

  ipcMain.handle('lc:host:updateServerConfig', async (_event, rawPatch: unknown) => {
    const patch = ServerConfigSchema.partial().parse(rawPatch);
    return host.updateServerConfig(patch);
  });

  ipcMain.handle('lc:host:stageAppPreview', async (_event, rawHtml: unknown) => {
    const html = z.string().min(1).max(128 * 1024).parse(rawHtml);
    const snapshot = await host.getSnapshot();
    const parsed = parseAndValidateLcAppHtml(html, {
      hostApprovedDomains: snapshot.serverConfig.approvedCustomAppDomains,
    });
    const token = randomBytes(12).toString('hex');
    if (stagedPreviews.size >= 16) {
      const oldestKey = stagedPreviews.keys().next().value;
      if (oldestKey) stagedPreviews.delete(oldestKey);
    }
    stagedPreviews.set(token, parsed.htmlSource);
    return { url: `lcapp://preview/${token}` };
  });

  ipcMain.handle('lc:host:publishCustomApp', async (_event, rawHtml: unknown) => {
    const html = z.string().min(1).max(128 * 1024).parse(rawHtml);
    return host.publishCustomApp(html);
  });

  ipcMain.handle('lc:host:removeCustomApp', async (_event, rawAppId: unknown) => {
    const appId = z.string().min(1).max(64).parse(rawAppId);
    await host.removeCustomApp(appId);
    return { ok: true };
  });

  ipcMain.handle('lc:host:resetCalibration', async () => host.resetCalibration());

  ipcMain.handle('lc:host:approveSoftwareUpdate', async (_event, rawOverride: unknown) => {
    const parsed = z
      .object({
        releaseId: z.string().trim().min(1).max(64).optional(),
        version: z.string().trim().min(1).max(32).optional(),
        buildNumber: z.string().trim().min(1).max(32).optional(),
        title: z.string().trim().min(1).max(80).optional(),
        releaseNotes: z.string().trim().max(2000).optional(),
        sizeLabel: z.string().trim().min(1).max(32).optional(),
        bundleUrl: z.string().url().nullable().optional(),
        bundleSha256: z.string().regex(/^[0-9a-f]{64}$/i).nullable().optional(),
        publishedBy: z.string().trim().min(1).max(64).optional(),
      })
      .optional()
      .parse(rawOverride);
    if (!parsed) {
      return host.approveAndPublishSoftwareUpdate();
    }
    const clean: Parameters<HostController['approveAndPublishSoftwareUpdate']>[0] = {};
    if (parsed.releaseId !== undefined) clean.releaseId = parsed.releaseId;
    if (parsed.version !== undefined) clean.version = parsed.version;
    if (parsed.buildNumber !== undefined) clean.buildNumber = parsed.buildNumber;
    if (parsed.title !== undefined) clean.title = parsed.title;
    if (parsed.releaseNotes !== undefined) clean.releaseNotes = parsed.releaseNotes;
    if (parsed.sizeLabel !== undefined) clean.sizeLabel = parsed.sizeLabel;
    if (parsed.bundleUrl !== undefined) clean.bundleUrl = parsed.bundleUrl;
    if (parsed.bundleSha256 !== undefined) clean.bundleSha256 = parsed.bundleSha256;
    if (parsed.publishedBy !== undefined) clean.publishedBy = parsed.publishedBy;
    return host.approveAndPublishSoftwareUpdate(clean);
  });

  ipcMain.handle('lc:host:importUpdateManifest', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import Software Update Manifest',
      filters: [{ name: 'Update Manifest JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true };
    }
    const raw = JSON.parse(fs.readFileSync(res.filePaths[0]!, 'utf8')) as unknown;
    const release = SoftwareUpdateReleaseSchema.parse(raw);
    host.receiveGlobalSoftwareUpdate(release);
    return { canceled: false, release };
  });

  ipcMain.handle('lc:host:clearSoftwareUpdate', async () => {
    await host.clearPublishedSoftwareUpdate();
    return { ok: true };
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

void app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  protocol.handle('lcapp', (request) => {
    try {
      const url = new URL(request.url);
      const token = url.pathname.replace(/^\/+/, '');
      const html = stagedPreviews.get(token);
      if (url.hostname === 'preview' && html) {
        return new Response(html, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': LCAPP_CSP,
            'Cache-Control': 'no-store',
          },
        });
      }
    } catch {
      // Invalid preview URL
    }
    return new Response('Preview not found', { status: 404 });
  });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
    const policy = details.url.startsWith('lcapp:')
      ? LCAPP_CSP
      : isDev
        ? DEV_CSP_POLICY
        : CSP_POLICY;
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [policy],
      },
    });
  });

  const guide = MapGuideSchema.parse(starterGuideRaw);
  const vault = createElectronVault(resolvedUserData, safeStorage);
  const firebaseAdapter = new FirebaseHostAdapter();

  controller = new HostController({
    vault,
    store: firebaseAdapter,
    guide,
    initialSettings: loadSettings(),
    connectFirebaseFn: (cfg, secret) => firebaseAdapter.connect(cfg, secret),
    disconnectFirebaseFn: () => firebaseAdapter.disconnect(),
    persistSettingsFn: saveSettings,
  });

  registerHostIpc(controller);
  createMainWindow();
});

app.on('before-quit', () => {
  if (controller) {
    void controller.shutdown();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
