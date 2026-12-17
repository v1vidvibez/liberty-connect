import { app, BrowserWindow, ipcMain, session } from 'electron';
import path from 'node:path';
import { PROTOCOL_VERSION } from '@liberty-connect/protocol';
import { ERLC_API_V2_BASE_URL, HOST_ONLY_SENTINEL } from './hostOnlySentinel.js';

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

function createMainWindow(): void {
  const win = new BrowserWindow({
    width: 1120,
    height: 760,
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

  createMainWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
