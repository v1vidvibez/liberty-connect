import { app, BrowserWindow, ipcMain, safeStorage, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { MapGuideSchema } from '@liberty-connect/map-core';
import {
  ClientAssignableRoleSchema,
  PROTOCOL_VERSION,
  ServerConfigSchema,
  SharedCloudConfigSchema,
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

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

const CSP_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

let mainWindow: BrowserWindow | null = null;
let controller: HostController | null = null;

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

function createMainWindow(): void {
  const win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 920,
    minHeight: 640,
    show: process.env.LIBERTY_CONNECT_HEADLESS !== '1',
    title: 'Liberty Connect Host',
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

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [CSP_POLICY],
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
