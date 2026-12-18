import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  screen,
  session,
} from 'electron';
import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
  CallStateSchema,
  EmergencyServiceTargetSchema,
  HostBridgeStatusSchema,
  LCAPP_CSP,
  PROTOCOL_VERSION,
  PlayerTelemetryDtoSchema,
  PublishedCustomAppSchema,
  RtdbPaths,
  SharedCloudConfigSchema,
  SoftwareUpdateReleaseSchema,
  validateSsrfTarget,
  type ActorContext,
  type Unsubscribe,
} from '@liberty-connect/protocol';
import cloudConfigRaw from '../../../../assets/cloud-config.json';
import { FirebasePhoneAdapter } from './firebasePhoneAdapter.js';
import { DiskLocalMediaStore } from './localMediaStore.js';
import { PhoneController } from './phoneStore.js';
import {
  PinLockDiskStore,
  createElectronPhoneVault,
  type PhoneSecretVault,
} from './securityStore.js';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lc-phone',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
  {
    scheme: 'lcapp',
    privileges: {
      standard: true,
      secure: true,
    },
  },
]);

const APP_ID = 'phone' as const;
const PROFILE_DIR = 'Phone';

if (process.env.LIBERTY_CONNECT_HEADLESS === '1') {
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
}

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
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; frame-src 'self' data: blob: lcapp:; connect-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

const DEV_CSP_POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; frame-src 'self' data: blob: lcapp:; connect-src 'self' data: blob: ws://localhost:* http://localhost:*; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

let mainWindow: BrowserWindow | null = null;
let mousePassthrough = false;
let dragOrigin: {
  winX: number;
  winY: number;
  width: number;
  height: number;
  cursorX: number;
  cursorY: number;
} | null = null;
let phoneController: PhoneController | null = null;
let mediaStore: DiskLocalMediaStore | null = null;
let phoneVault: PhoneSecretVault | null = null;
let firebaseAdapter: FirebasePhoneAdapter | null = null;
let cloudUnsubs: Unsubscribe[] = [];

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.avif': 'image/avif',
  '.usdc': 'application/octet-stream',
  '.woff2': 'font/woff2',
};

const PHONE_UNFOLDED_WIDTH = 696;
const PHONE_HEIGHT = 496;

function resolvePhoneIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../icon.png'),
    path.resolve(__dirname, '../../../../assets/icons/phone.png'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function createMainWindow(): void {
  const isHeadless = process.env.LIBERTY_CONNECT_HEADLESS === '1';
  const iconPath = resolvePhoneIconPath();
  const win = new BrowserWindow({
    width: PHONE_UNFOLDED_WIDTH,
    height: PHONE_HEIGHT,
    minWidth: 360,
    minHeight: 400,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    center: true,
    show: !isHeadless,
    title: 'Liberty Connect Phone',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      ...(isHeadless ? { backgroundThrottling: false } : {}),
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedDev = process.env.ELECTRON_RENDERER_URL;
    if (allowedDev && targetUrl.startsWith(allowedDev)) {
      return;
    }
    if (!targetUrl.startsWith('lc-phone://app/') && !targetUrl.startsWith('file://')) {
      event.preventDefault();
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadURL('lc-phone://app/index.html');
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
    headless: process.env.LIBERTY_CONNECT_HEADLESS === '1',
  }));

  ipcMain.handle('lc:phone:windowAction', (_e, rawAction: unknown) => {
    const action = z.enum(['minimize', 'close']).parse(rawAction);
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'close') mainWindow.close();
  });

  ipcMain.handle('lc:phone:setWindowFolded', () => {
    // Keep the transparent window fixed at PHONE_UNFOLDED_WIDTH x PHONE_HEIGHT so folding/unfolding
    // never triggers a Windows DWM/ANGLE swap-chain resize flash; click-through handles transparency.
    return;
  });

  ipcMain.on('lc:phone:setMousePassthrough', (_e, rawIgnore: unknown) => {
    const ignore = rawIgnore === true;
    if (!mainWindow || mainWindow.isDestroyed() || process.env.LIBERTY_CONNECT_HEADLESS === '1') {
      return;
    }
    if (ignore === mousePassthrough) return;
    mousePassthrough = ignore;
    if (ignore) {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      mainWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('lc:phone:windowDragStart', () => {
    if (!mainWindow || mainWindow.isDestroyed() || process.env.LIBERTY_CONNECT_HEADLESS === '1') {
      dragOrigin = null;
      return;
    }
    if (mousePassthrough) {
      mousePassthrough = false;
      mainWindow.setIgnoreMouseEvents(false);
    }
    const bounds = mainWindow.getBounds();
    const cursor = screen.getCursorScreenPoint();
    dragOrigin = {
      winX: bounds.x,
      winY: bounds.y,
      width: bounds.width,
      height: bounds.height,
      cursorX: cursor.x,
      cursorY: cursor.y,
    };
  });

  ipcMain.on('lc:phone:windowDragMove', () => {
    if (!dragOrigin || !mainWindow || mainWindow.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    mainWindow.setBounds(
      {
        x: Math.round(dragOrigin.winX + (cursor.x - dragOrigin.cursorX)),
        y: Math.round(dragOrigin.winY + (cursor.y - dragOrigin.cursorY)),
        width: dragOrigin.width,
        height: dragOrigin.height,
      },
      false,
    );
  });

  ipcMain.on('lc:phone:windowDragEnd', () => {
    dragOrigin = null;
  });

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
    void connectCloudIfConfigured(ctrl, phoneVault);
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
    void connectCloudIfConfigured(ctrl, phoneVault);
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

  ipcMain.handle('lc:phone:checkSoftwareUpdate', async () => {
    if (firebaseAdapter?.isConnected()) {
      const uid = firebaseAdapter.getUid();
      const snap = ctrl.getSnapshot();
      if (uid) {
        try {
          const actor: ActorContext = { uid, role: snap.role, isHost: false };
          const raw = await firebaseAdapter.get<unknown>(actor, RtdbPaths.publicSoftwareUpdate());
          const parsed = SoftwareUpdateReleaseSchema.safeParse(raw);
          ctrl.applyCloudSync({ availableUpdate: parsed.success ? parsed.data : null });
        } catch {
          // Keep last known update state if offline or unreadable
        }
      }
    }
    ctrl.markUpdateChecked();
    return ctrl.getSnapshot();
  });

  ipcMain.handle('lc:phone:installSoftwareUpdate', async () => {
    const snap = ctrl.getSnapshot();
    const release = snap.softwareUpdate.availableUpdate;
    if (!release) {
      throw new Error('No software update is currently available from your Host.');
    }

    let otaDir: string | null = null;
    if (release.bundleUrl) {
      const parsedUrl = new URL(release.bundleUrl);
      const records = await dns.lookup(parsedUrl.hostname, { all: true });
      const resolvedIps = records.map((r) => r.address);
      const safeUrl = validateSsrfTarget(release.bundleUrl, resolvedIps, [parsedUrl.hostname]);

      const res = await fetch(safeUrl.toString());
      if (!res.ok) {
        throw new Error(`Failed to download update bundle (${res.status}).`);
      }
      const rawText = await res.text();
      if (Buffer.byteLength(rawText, 'utf8') > 25 * 1024 * 1024) {
        throw new Error('OTA update bundle exceeds 25 MB limit.');
      }
      if (release.bundleSha256) {
        const digest = createHash('sha256').update(rawText, 'utf8').digest('hex');
        if (digest.toLowerCase() !== release.bundleSha256.toLowerCase()) {
          throw new Error('OTA update bundle SHA-256 verification failed.');
        }
      }

      const bundleSchema = z.object({
        schemaVersion: z.literal(1),
        files: z.record(z.string(), z.string()),
      });
      const bundle = bundleSchema.parse(JSON.parse(rawText));
      const safeId = release.releaseId.replace(/[^a-zA-Z0-9._-]/g, '_');
      const targetDir = path.resolve(resolvedUserData, 'ota-updates', safeId, 'renderer');
      fs.rmSync(targetDir, { recursive: true, force: true });
      fs.mkdirSync(targetDir, { recursive: true });

      for (const [relPath, b64] of Object.entries(bundle.files)) {
        const normalized = relPath.replace(/^\/+/, '');
        if (!normalized || normalized.includes('..') || path.isAbsolute(normalized)) {
          throw new Error(`Unsafe OTA file path: ${relPath}`);
        }
        const dest = path.resolve(targetDir, normalized);
        if (!dest.startsWith(targetDir + path.sep)) {
          throw new Error(`OTA path escapes target directory: ${relPath}`);
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
      }
      otaDir = targetDir;
    }

    ctrl.completeSoftwareUpdateInstall(release, otaDir);
    return { snapshot: ctrl.getSnapshot(), requiresReload: Boolean(otaDir) };
  });
}

async function connectCloudIfConfigured(
  ctrl: PhoneController,
  vault: PhoneSecretVault | null,
): Promise<void> {
  for (const unsub of cloudUnsubs) {
    try {
      unsub();
    } catch {
      // Ignore cleanup errors
    }
  }
  cloudUnsubs = [];

  if (!vault) return;
  const creds = vault.getPairingCredentials();
  if (
    !creds ||
    creds.firebaseConfig.apiKey === 'local-standalone' ||
    creds.firebaseConfig.databaseURL.endsWith('.invalid')
  ) {
    ctrl.setFirebaseConnected(false);
    return;
  }

  try {
    firebaseAdapter ??= new FirebasePhoneAdapter();
    const { uid } = await firebaseAdapter.connect(creds.firebaseConfig);
    ctrl.setFirebaseConnected(true);
    const snap = ctrl.getSnapshot();
    const actor: ActorContext = { uid, role: snap.role, isHost: false };

    cloudUnsubs.push(
      firebaseAdapter.subscribe(actor, RtdbPaths.publicHostStatus(), (val) => {
        const parsed = HostBridgeStatusSchema.safeParse(val);
        if (parsed.success) ctrl.applyCloudSync({ hostStatus: parsed.data });
      }),
      firebaseAdapter.subscribe(actor, RtdbPaths.publicTelemetry(), (val) => {
        if (!val || typeof val !== 'object') return;
        const players = Object.values(val as Record<string, unknown>)
          .map((item) => PlayerTelemetryDtoSchema.safeParse(item))
          .filter((res) => res.success)
          .map((res) => res.data);
        ctrl.applyCloudSync({ livePlayers: players });
      }),
      firebaseAdapter.subscribe(actor, RtdbPaths.publicCalibration(), (val) => {
        if (!val || typeof val !== 'object') return;
        const v = val as { verified?: unknown; anchorCount?: unknown; lastReason?: unknown };
        ctrl.applyCloudSync({
          calibration: {
            verified: v.verified === true,
            anchorCount: typeof v.anchorCount === 'number' ? v.anchorCount : 0,
            lastReason: typeof v.lastReason === 'string' ? v.lastReason : null,
          },
        });
      }),
      firebaseAdapter.subscribe(actor, RtdbPaths.publicCustomApps(), (val) => {
        if (!val || typeof val !== 'object') return;
        const apps = Object.values(val as Record<string, unknown>)
          .map((item) => PublishedCustomAppSchema.safeParse(item))
          .filter((res) => res.success)
          .map((res) => res.data);
        ctrl.applyCloudSync({ serverCustomApps: apps });
      }),
      firebaseAdapter.subscribe(actor, RtdbPaths.publicSoftwareUpdate(), (val) => {
        const parsed = SoftwareUpdateReleaseSchema.safeParse(val);
        ctrl.applyCloudSync({ availableUpdate: parsed.success ? parsed.data : null });
      }),
    );
  } catch {
    ctrl.setFirebaseConnected(false);
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

void app.whenReady().then(() => {
  const rendererRoot = path.resolve(__dirname, '../renderer');
  protocol.handle('lc-phone', (request) => {
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
    if (!relPath || relPath.endsWith('/')) {
      relPath = `${relPath}index.html`;
    }
    let resolved: string | null = null;
    const otaDir = phoneController?.getActiveOtaDir();
    if (otaDir) {
      const otaRoot = path.resolve(otaDir);
      const otaCandidate = path.resolve(otaRoot, relPath);
      if (
        (otaCandidate.startsWith(otaRoot + path.sep) || otaCandidate === otaRoot) &&
        fs.existsSync(otaCandidate) &&
        !fs.statSync(otaCandidate).isDirectory()
      ) {
        resolved = otaCandidate;
      }
    }
    if (!resolved) {
      const fallback = path.resolve(rendererRoot, relPath);
      if (!fallback.startsWith(rendererRoot + path.sep) && fallback !== rendererRoot) {
        return new Response('Forbidden', { status: 403 });
      }
      if (!fs.existsSync(fallback) || fs.statSync(fallback).isDirectory()) {
        return new Response('Not Found', { status: 404 });
      }
      resolved = fallback;
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    return net.fetch(pathToFileURL(resolved).toString()).then(
      (res) =>
        new Response(res.body, {
          status: res.status,
          headers: {
            'Content-Type': mime,
            'Access-Control-Allow-Origin': '*',
          },
        }),
    );
  });

  protocol.handle('lcapp', (request) => {
    try {
      const reqUrl = new URL(request.url);
      const appId = decodeURIComponent(reqUrl.pathname.replace(/^\/+/, ''));
      const snap = phoneController?.getSnapshot();
      const target =
        snap?.localCustomApps.find((a) => a.appId === appId) ??
        snap?.serverCustomApps.find((a) => a.appId === appId);
      if (target) {
        const storage = snap?.customAppStorage[appId] ?? {};
        const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${LCAPP_CSP.replace(/"/g, '&quot;')}">`;
        const bridgeScript = `<script>window.libertyConnect={storage:(function(d,id){return{get:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},set:function(k,v){var s=String(v);d[k]=s;parent.postMessage({type:'lc:app:storage:set',appId:id,key:String(k),value:s},'*')},all:function(){return Object.assign({},d)}}})(${JSON.stringify(storage)},${JSON.stringify(appId)})};</script>`;
        const injection = `${cspMeta}${bridgeScript}`;
        const html = /<head\b[^>]*>/i.test(target.htmlSource)
          ? target.htmlSource.replace(/<head\b[^>]*>/i, (m) => `${m}${injection}`)
          : `<!doctype html><html><head>${injection}</head><body>${target.htmlSource}</body></html>`;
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
      // Invalid custom app request
    }
    return new Response('Custom app not found', { status: 404 });
  });

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'media' && phoneController?.isCaptureConsentGranted()) {
      callback(true);
      return;
    }
    callback(false);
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

  mediaStore = new DiskLocalMediaStore(resolvedUserData);
  phoneVault = createElectronPhoneVault(resolvedUserData, safeStorage);
  phoneController = new PhoneController({
    userDataDir: resolvedUserData,
    pinStore: new PinLockDiskStore(resolvedUserData),
    vault: phoneVault,
    mediaStore,
  });

  registerPhoneIpc(phoneController, mediaStore);
  void connectCloudIfConfigured(phoneController, phoneVault);
  createMainWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
