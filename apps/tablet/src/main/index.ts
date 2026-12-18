import { app, BrowserWindow, ipcMain, safeStorage, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  ClientAssignableRoleSchema,
  PROTOCOL_VERSION,
  RecordKindSchema,
  SharedCloudConfigSchema,
  UnitStatusSchema,
} from '@liberty-connect/protocol';
import cloudConfigRaw from '../../../../assets/cloud-config.json';
import { TabletController, type TabletAgency } from './tabletController.js';
import { createElectronTabletVault } from './tabletVault.js';

const APP_ID = 'tablet' as const;
const PROFILE_DIR = 'Tablet';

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

const CSP_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

const DEV_CSP_POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob: ws://localhost:* http://localhost:*; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

let mainWindow: BrowserWindow | null = null;
let tabletController: TabletController | null = null;

function resolveTabletIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../icon.png'),
    path.resolve(__dirname, '../../../../assets/icons/tablet.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function createMainWindow(): void {
  const iconPath = resolveTabletIconPath();
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 620,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    show: process.env.LIBERTY_CONNECT_HEADLESS !== '1',
    title: 'Liberty Connect Tablet',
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

const CadActionSchema = z.enum([
  'acknowledge',
  'accept',
  'en_route',
  'on_scene',
  'request_assistance',
  'resolve',
  'close',
]);

function registerTabletIpc(ctrl: TabletController): void {
  ipcMain.handle('lc:getRuntimeInfo', () => ({
    appId: APP_ID,
    protocolVersion: PROTOCOL_VERSION,
    userDataPath: app.getPath('userData'),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    headless: process.env.LIBERTY_CONNECT_HEADLESS === '1',
  }));

  ipcMain.handle('lc:tablet:windowAction', (_e, rawAction: unknown) => {
    const action = z.enum(['minimize', 'maximize', 'close']).parse(rawAction);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (action === 'minimize') {
      mainWindow.minimize();
    } else if (action === 'maximize') {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
    } else if (action === 'close') {
      mainWindow.close();
    }
  });

  ipcMain.handle('lc:tablet:getSnapshot', () => ctrl.getSnapshot());

  ipcMain.handle('lc:tablet:setTheme', (_e, rawTheme: unknown) => {
    ctrl.setTheme(z.enum(['dark', 'light']).parse(rawTheme));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:setUnitStatus', async (_e, rawStatus: unknown) => {
    await ctrl.setUnitStatus(UnitStatusSchema.parse(rawStatus));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:advanceIncident', async (_e, raw: unknown) => {
    const parsed = z.object({ incidentId: z.string().min(1), action: CadActionSchema }).parse(raw);
    await ctrl.advanceIncident(parsed.incidentId, parsed.action);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:attachPrivateNote', async (_e, raw: unknown) => {
    const parsed = z.object({ incidentId: z.string().min(1), body: z.string().min(1) }).parse(raw);
    await ctrl.attachPrivateNote(parsed.incidentId, parsed.body);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:addIncidentMessage', async (_e, raw: unknown) => {
    const parsed = z.object({ incidentId: z.string().min(1), body: z.string().min(1) }).parse(raw);
    await ctrl.addIncidentMessage(parsed.incidentId, parsed.body);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:setMapDestination', (_e, rawPin: unknown) => {
    const pin = z
      .object({ u: z.number().finite(), v: z.number().finite(), label: z.string().min(1) })
      .nullable()
      .parse(rawPin);
    ctrl.setMapDestination(pin);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:createRecord', async (_e, raw: unknown) => {
    const parsed = z
      .object({
        kind: RecordKindSchema,
        title: z.string().min(1).max(160),
        subject: z.string().min(1).max(128),
        details: z.string().max(4000),
      })
      .parse(raw);
    await ctrl.createRecord(parsed);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:updateRecord', async (_e, raw: unknown) => {
    const parsed = z
      .object({
        recordId: z.string().min(1),
        title: z.string().min(1).optional(),
        subject: z.string().min(1).optional(),
        details: z.string().optional(),
        editSummary: z.string().min(1).max(240),
      })
      .parse(raw);
    const patch: { title?: string; subject?: string; details?: string } = {};
    if (parsed.title !== undefined) patch.title = parsed.title;
    if (parsed.subject !== undefined) patch.subject = parsed.subject;
    if (parsed.details !== undefined) patch.details = parsed.details;
    await ctrl.updateRecord(parsed.recordId, patch, parsed.editSummary);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:archiveRecord', async (_e, raw: unknown) => {
    const parsed = z.object({ recordId: z.string().min(1), archived: z.boolean() }).parse(raw);
    await ctrl.archiveRecord(parsed.recordId, parsed.archived);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:deleteRecord', async (_e, rawId: unknown) => {
    await ctrl.deleteRecord(z.string().min(1).parse(rawId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:addShiftNote', (_e, rawText: unknown) => {
    ctrl.addShiftNote(z.string().min(1).max(500).parse(rawText));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:sendQuickDm', (_e, raw: unknown) => {
    const parsed = z.object({ toUsername: z.string().min(1), body: z.string().min(1) }).parse(raw);
    ctrl.sendQuickDm(parsed.toUsername, parsed.body);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:submitCommand', async (_e, rawCmd: unknown) => {
    await ctrl.submitCommandRequest(z.string().min(1).max(256).parse(rawCmd));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:confirmCommandEffect', (_e, rawId: unknown) => {
    ctrl.confirmCommandEffectManually(z.string().min(1).parse(rawId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:savePairing', (_e, raw: unknown) => {
    const parsed = z
      .object({
        uid: z.string().min(1),
        username: z.string().min(2).max(32),
        role: ClientAssignableRoleSchema,
        pairingToken: z.string().min(8),
        firebaseConfig: z.object({
          apiKey: z.string().min(10),
          authDomain: z.string().min(4),
          databaseURL: z.string().url(),
          projectId: z.string().min(2),
          appId: z.string().min(4),
        }),
      })
      .parse(raw);
    ctrl.savePairingCredentials(parsed);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:joinServer', (_e, raw: unknown) => {
    const parsed = z
      .object({
        username: z.string().trim().min(2).max(32),
        serverCode: z.string().trim().min(2).max(32),
        inviteCode: z.string().trim().min(4).max(32),
        role: ClientAssignableRoleSchema.optional(),
      })
      .parse(raw);
    const sharedCloud = SharedCloudConfigSchema.safeParse(cloudConfigRaw);
    ctrl.joinServer(parsed, sharedCloud.success ? sharedCloud.data : null);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:tablet:signOut', () => {
    ctrl.signOut();
    return ctrl.getSnapshot();
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

void app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const policy = process.env.ELECTRON_RENDERER_URL ? DEV_CSP_POLICY : CSP_POLICY;
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [policy],
      },
    });
  });

  const testRoleEnv = process.env.LIBERTY_CONNECT_TABLET_TEST_ROLE;
  const TestRoleEnvSchema = z.enum(['police', 'sheriff', 'fire_ems', 'ems', 'civilian']);
  const parsedTestEnv = testRoleEnv ? TestRoleEnvSchema.safeParse(testRoleEnv) : null;

  const resolveTestIdentity = (
    envVal: z.infer<typeof TestRoleEnvSchema>,
  ): {
    uid: string;
    username: string;
    role: 'police' | 'fire_ems' | 'civilian';
    agency: TabletAgency;
    callsign: string | null;
  } => {
    switch (envVal) {
      case 'police':
        return {
          uid: 'e2e-police',
          username: 'OfficerJordan',
          role: 'police',
          agency: 'pd',
          callsign: '1-L-12',
        };
      case 'sheriff':
        return {
          uid: 'e2e-sheriff',
          username: 'DeputyJordan',
          role: 'police',
          agency: 'sheriff',
          callsign: 'SO-44',
        };
      case 'fire_ems':
        return {
          uid: 'e2e-fire_ems',
          username: 'CaptTaylor',
          role: 'fire_ems',
          agency: 'fire',
          callsign: 'ENG-4',
        };
      case 'ems':
        return {
          uid: 'e2e-ems',
          username: 'MedicTaylor',
          role: 'fire_ems',
          agency: 'ems',
          callsign: 'MED-2',
        };
      case 'civilian':
        return {
          uid: 'e2e-civilian',
          username: 'CivAlex',
          role: 'civilian',
          agency: 'civilian',
          callsign: null,
        };
    }
  };

  const testIdentity = parsedTestEnv?.success ? resolveTestIdentity(parsedTestEnv.data) : null;

  tabletController = new TabletController({
    userDataDir: resolvedUserData,
    vault: createElectronTabletVault(resolvedUserData, safeStorage),
    ...(testIdentity ? { initialIdentity: testIdentity } : {}),
  });

  if (testIdentity && testIdentity.role !== 'civilian') {
    await tabletController.seedOrCreateIncident({
      incidentId: 'e2e-inc-police',
      reporterUid: 'civ-caller-1',
      reporterUsername: 'CallerSam',
      targetService: 'police',
      priority: 'high',
      category: 'Reckless Driving',
      description: 'Dark sedan speeding eastbound on Liberty Boulevard',
      pin: { u: 520, v: 960, label: 'Liberty Boulevard (101)' },
    });
    await tabletController.seedOrCreateIncident({
      incidentId: 'e2e-inc-fire',
      reporterUid: 'civ-caller-2',
      reporterUsername: 'CallerPat',
      targetService: 'fire_ems',
      priority: 'critical',
      category: 'Structure Smoke',
      description: 'Smoke reported near Springfield Service Station',
      pin: { u: 1720, v: 1320, label: 'Valley Parkway (310)' },
    });
  }

  registerTabletIpc(tabletController);
  createMainWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
