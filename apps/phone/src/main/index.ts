import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  safeStorage,
  session,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  CallStateSchema,
  EmergencyServiceTargetSchema,
  PROTOCOL_VERSION,
  SharedCloudConfigSchema,
} from '@liberty-connect/protocol';
import cloudConfigRaw from '../../../../assets/cloud-config.json';
import { DiskLocalMediaStore } from './localMediaStore.js';
import { PhoneController } from './phoneStore.js';
import {
  PinLockDiskStore,
  createElectronPhoneVault,
} from './securityStore.js';

const APP_ID = 'phone' as const;
const PROFILE_DIR = 'Phone';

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
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; frame-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

let mainWindow: BrowserWindow | null = null;
let phoneController: PhoneController | null = null;
let mediaStore: DiskLocalMediaStore | null = null;

function createMainWindow(): void {
  const win = new BrowserWindow({
    width: 440,
    height: 840,
    minWidth: 380,
    minHeight: 680,
    show: process.env.LIBERTY_CONNECT_HEADLESS !== '1',
    title: 'Liberty Connect Phone',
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

function registerPhoneIpc(ctrl: PhoneController, media: DiskLocalMediaStore): void {
  ipcMain.handle('lc:getRuntimeInfo', () => ({
    appId: APP_ID,
    protocolVersion: PROTOCOL_VERSION,
    userDataPath: app.getPath('userData'),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  }));

  ipcMain.handle('lc:phone:getSnapshot', () => ctrl.getSnapshot());

  ipcMain.handle('lc:phone:completeOnboarding', (_e, raw: unknown) => {
    const parsed = z
      .object({
        theme: z.enum(['dark', 'light']),
        textScale: z.enum(['small', 'default', 'large', 'xl']),
        pin: z.string().regex(/^\d{4,8}$/),
        username: z.string().optional(),
      })
      .parse(raw);
    ctrl.completeOnboarding({
      theme: parsed.theme,
      textScale: parsed.textScale,
      pin: parsed.pin,
      ...(parsed.username !== undefined ? { username: parsed.username } : {}),
    });
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:unlockPin', (_e, rawPin: unknown) => {
    const pin = z.string().parse(rawPin);
    const ok = ctrl.unlockWithPin(pin);
    return { ok, snapshot: ctrl.getSnapshot() };
  });

  ipcMain.handle('lc:phone:lock', () => {
    ctrl.lockPhone();
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:updatePreferences', (_e, rawPatch: unknown) => {
    const patch = z
      .object({
        theme: z.enum(['dark', 'light']).optional(),
        textScale: z.enum(['small', 'default', 'large', 'xl']).optional(),
        wallpaperId: z.string().min(1).max(64).optional(),
        focusMode: z.boolean().optional(),
        silentMode: z.boolean().optional(),
      })
      .parse(rawPatch);
    const cleanPatch: Record<string, unknown> = {};
    if (patch.theme !== undefined) cleanPatch.theme = patch.theme;
    if (patch.textScale !== undefined) cleanPatch.textScale = patch.textScale;
    if (patch.wallpaperId !== undefined) cleanPatch.wallpaperId = patch.wallpaperId;
    if (patch.focusMode !== undefined) cleanPatch.focusMode = patch.focusMode;
    if (patch.silentMode !== undefined) cleanPatch.silentMode = patch.silentMode;
    ctrl.updatePreferences(cleanPatch);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:updateHomeLayout', (_e, rawLayout: unknown) => {
    const layout = z
      .object({
        appOrder: z.array(z.string()),
        dock: z.array(z.string()).max(5),
        folders: z.array(
          z.object({
            folderId: z.string(),
            name: z.string(),
            appIds: z.array(z.string()),
          }),
        ),
      })
      .parse(rawLayout);
    ctrl.updateHomeLayout(layout);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:setCaptureConsent', (_e, rawGranted: unknown) => {
    const granted = z.boolean().parse(rawGranted);
    ctrl.setCaptureConsent(granted);
    return { granted: ctrl.isCaptureConsentGranted() };
  });

  ipcMain.handle('lc:phone:listCaptureSources', async () => {
    if (!ctrl.isCaptureConsentGranted()) {
      throw new Error('Explicit user capture consent is required before listing capture sources.');
    }
    const sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: 240, height: 140 },
    });
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      thumbnailDataUrl: s.thumbnail.toDataURL(),
    }));
  });

  ipcMain.handle('lc:phone:savePhotoBytes', async (_e, raw: unknown) => {
    const parsed = z
      .object({
        mediaId: z.string().min(1).max(128),
        bytes: z.instanceof(Uint8Array),
        label: z.string().max(120).default('Captured Photo'),
      })
      .parse(raw);
    await media.saveFromBytes(parsed.mediaId, parsed.bytes, parsed.label);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:mutateMedia', (_e, raw: unknown) => {
    const parsed = z
      .object({
        mediaId: z.string().min(1),
        action: z.enum(['favorite', 'rotate', 'softDelete', 'restore', 'permanentDelete', 'crop']),
      })
      .parse(raw);
    switch (parsed.action) {
      case 'favorite':
        media.toggleFavorite(parsed.mediaId);
        break;
      case 'rotate':
        media.rotate(parsed.mediaId);
        break;
      case 'softDelete':
        media.softDelete(parsed.mediaId);
        break;
      case 'restore':
        media.restore(parsed.mediaId);
        break;
      case 'permanentDelete':
        media.permanentDelete(parsed.mediaId);
        break;
      case 'crop':
        media.setCrop(parsed.mediaId, { xPct: 10, yPct: 10, wPct: 80, hPct: 80 });
        break;
    }
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:exportMedia', async (_e, rawMediaId: unknown) => {
    const mediaId = z.string().min(1).parse(rawMediaId);
    const res = await dialog.showSaveDialog({
      title: 'Export Photo',
      defaultPath: `${mediaId}.png`,
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    media.exportToFile(mediaId, res.filePath);
    return { canceled: false, filePath: res.filePath };
  });

  ipcMain.handle('lc:phone:sendMessage', async (_e, raw: unknown) => {
    const parsed = z
      .object({
        threadId: z.string().min(1).max(64),
        body: z.string().min(1).max(2000),
        attachMediaId: z.string().optional(),
        pin: z.object({ u: z.number(), v: z.number(), label: z.string().optional() }).optional(),
      })
      .parse(raw);
    await ctrl.sendMessage({
      threadId: parsed.threadId,
      body: parsed.body,
      ...(parsed.attachMediaId !== undefined ? { attachMediaId: parsed.attachMediaId } : {}),
      ...(parsed.pin !== undefined
        ? {
            pin: {
              u: parsed.pin.u,
              v: parsed.pin.v,
              ...(parsed.pin.label !== undefined ? { label: parsed.pin.label } : {}),
            },
          }
        : {}),
    });
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:toggleThreadMute', (_e, rawThreadId: unknown) => {
    ctrl.toggleThreadMute(z.string().min(1).parse(rawThreadId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:startCall', (_e, raw: unknown) => {
    const parsed = z.object({ calleeUid: z.string().min(1), calleeUsername: z.string().min(1) }).parse(raw);
    ctrl.startCall(parsed.calleeUid, parsed.calleeUsername);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:transitionCall', (_e, raw: unknown) => {
    const parsed = z.object({ callId: z.string().min(1), nextState: CallStateSchema }).parse(raw);
    ctrl.transitionCall(parsed.callId, parsed.nextState);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:create911', (_e, raw: unknown) => {
    const parsed = z
      .object({
        targetService: EmergencyServiceTargetSchema,
        category: z.string().min(1).max(64),
        description: z.string().min(1).max(1500),
        pin: z.object({ u: z.number(), v: z.number(), label: z.string().optional() }).nullable().optional(),
      })
      .parse(raw);
    ctrl.create911Incident({
      targetService: parsed.targetService,
      category: parsed.category,
      description: parsed.description,
      ...(parsed.pin !== undefined
        ? {
            pin:
              parsed.pin === null
                ? null
                : {
                    u: parsed.pin.u,
                    v: parsed.pin.v,
                    ...(parsed.pin.label !== undefined ? { label: parsed.pin.label } : {}),
                  },
          }
        : {}),
    });
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:add911Message', (_e, raw: unknown) => {
    const parsed = z.object({ incidentId: z.string().min(1), body: z.string().min(1).max(1500) }).parse(raw);
    ctrl.add911Message(parsed.incidentId, parsed.body);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:upsertContact', (_e, raw: unknown) => {
    const parsed = z
      .object({
        id: z.string().optional(),
        name: z.string().min(1).max(64),
        username: z.string().min(1).max(32),
        roleLabel: z.string().max(32).default('Peer'),
        phoneTag: z.string().max(32).default(''),
        notes: z.string().max(240).default(''),
      })
      .parse(raw);
    ctrl.upsertContact({
      name: parsed.name,
      username: parsed.username,
      roleLabel: parsed.roleLabel,
      phoneTag: parsed.phoneTag,
      notes: parsed.notes,
      ...(parsed.id !== undefined ? { id: parsed.id } : {}),
    });
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:deleteContact', (_e, rawId: unknown) => {
    ctrl.deleteContact(z.string().min(1).parse(rawId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:upsertNote', (_e, raw: unknown) => {
    const parsed = z.object({ id: z.string().optional(), title: z.string().min(1), body: z.string() }).parse(raw);
    ctrl.upsertNote({
      title: parsed.title,
      body: parsed.body,
      ...(parsed.id !== undefined ? { id: parsed.id } : {}),
    });
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:deleteNote', (_e, rawId: unknown) => {
    ctrl.deleteNote(z.string().min(1).parse(rawId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:addCalendarEvent', (_e, raw: unknown) => {
    const parsed = z.object({ title: z.string().min(1), dateIso: z.string().min(4), notes: z.string().default('') }).parse(raw);
    ctrl.addCalendarEvent(parsed);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:deleteCalendarEvent', (_e, rawId: unknown) => {
    ctrl.deleteCalendarEvent(z.string().min(1).parse(rawId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:addReminder', (_e, raw: unknown) => {
    const parsed = z.object({ title: z.string().min(1), dueAt: z.number().int().positive() }).parse(raw);
    ctrl.addReminder(parsed);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:toggleReminder', (_e, rawId: unknown) => {
    ctrl.toggleReminder(z.string().min(1).parse(rawId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:deleteReminder', (_e, rawId: unknown) => {
    ctrl.deleteReminder(z.string().min(1).parse(rawId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:markAllNotificationsRead', () => {
    ctrl.markAllNotificationsRead();
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:transferPoints', (_e, raw: unknown) => {
    const parsed = z
      .object({ toUid: z.string().min(1), amount: z.number().int().positive(), memo: z.string().default('') })
      .parse(raw);
    ctrl.transferPoints(parsed.toUid, parsed.amount, parsed.memo);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:installCustomApp', (_e, rawHtml: unknown) => {
    ctrl.installCustomAppFromHtml(z.string().min(1).parse(rawHtml));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:removeCustomApp', (_e, rawId: unknown) => {
    ctrl.removeLocalCustomApp(z.string().min(1).parse(rawId));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:setCustomAppStorage', (_e, raw: unknown) => {
    const parsed = z.object({ appId: z.string().min(1), key: z.string().min(1), value: z.string() }).parse(raw);
    ctrl.setCustomAppStorageValue(parsed.appId, parsed.key, parsed.value);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:exportBackup', () => ctrl.exportSafeBackupJson());

  ipcMain.handle('lc:phone:importBackup', (_e, rawJson: unknown) => {
    ctrl.importSafeBackupJson(z.string().min(2).parse(rawJson));
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:savePairing', (_e, raw: unknown) => {
    const parsed = z
      .object({
        uid: z.string().min(1),
        username: z.string().min(2).max(32),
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

  ipcMain.handle('lc:phone:joinServer', (_e, raw: unknown) => {
    const parsed = z
      .object({
        username: z.string().trim().min(2).max(32),
        serverCode: z.string().trim().min(2).max(32),
        inviteCode: z.string().trim().min(4).max(32),
      })
      .parse(raw);
    const sharedCloud = SharedCloudConfigSchema.safeParse(cloudConfigRaw);
    ctrl.joinServer(parsed, sharedCloud.success ? sharedCloud.data : null);
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:importCustomAppFile', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import .lcapp.html',
      filters: [{ name: 'Liberty Connect App', extensions: ['html', 'lcapp.html'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { canceled: true };
    const html = fs.readFileSync(res.filePaths[0]!, 'utf8');
    ctrl.installCustomAppFromHtml(html);
    return { canceled: false, snapshot: ctrl.getSnapshot() };
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

void app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'media' && phoneController?.isCaptureConsentGranted()) {
      callback(true);
      return;
    }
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

  mediaStore = new DiskLocalMediaStore(resolvedUserData);
  phoneController = new PhoneController({
    userDataDir: resolvedUserData,
    pinStore: new PinLockDiskStore(resolvedUserData),
    vault: createElectronPhoneVault(resolvedUserData, safeStorage),
    mediaStore,
  });

  registerPhoneIpc(phoneController, mediaStore);
  createMainWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
