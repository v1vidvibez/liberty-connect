import { contextBridge, ipcRenderer } from 'electron';

export interface HostRuntimeInfo {
  appId: 'host';
  protocolVersion: number;
  userDataPath: string;
  sandbox: boolean;
  contextIsolation: boolean;
  nodeIntegration: boolean;
}

contextBridge.exposeInMainWorld('libertyConnect', {
  appId: 'host' as const,
  getRuntimeInfo: async (): Promise<HostRuntimeInfo> => {
    const info = (await ipcRenderer.invoke('lc:getRuntimeInfo')) as HostRuntimeInfo;
    return {
      appId: info.appId,
      protocolVersion: info.protocolVersion,
      userDataPath: info.userDataPath,
      sandbox: info.sandbox,
      contextIsolation: info.contextIsolation,
      nodeIntegration: info.nodeIntegration,
    };
  },
  host: {
    getSnapshot: () => ipcRenderer.invoke('lc:host:getSnapshot'),
    quickStartServer: (serverName: string) =>
      ipcRenderer.invoke('lc:host:quickStartServer', serverName),
    connectFirebase: (input: unknown) => ipcRenderer.invoke('lc:host:connectFirebase', input),
    setServerKey: (key: string) => ipcRenderer.invoke('lc:host:setServerKey', key),
    clearServerKey: () => ipcRenderer.invoke('lc:host:clearServerKey'),
    skipToStandalone: () => ipcRenderer.invoke('lc:host:skipToStandalone'),
    completeWizard: () => ipcRenderer.invoke('lc:host:completeWizard'),
    testErlcConnection: () => ipcRenderer.invoke('lc:host:testErlcConnection'),
    startPolling: () => ipcRenderer.invoke('lc:host:startPolling'),
    stopPolling: () => ipcRenderer.invoke('lc:host:stopPolling'),
    createAccount: (input: unknown) => ipcRenderer.invoke('lc:host:createAccount', input),
    updateAccount: (input: unknown) => ipcRenderer.invoke('lc:host:updateAccount', input),
    deleteAccount: (uid: string) => ipcRenderer.invoke('lc:host:deleteAccount', uid),
    createInvite: (input: unknown) => ipcRenderer.invoke('lc:host:createInvite', input),
    setUserRole: (input: unknown) => ipcRenderer.invoke('lc:host:setUserRole', input),
    revokeDevice: (uid: string) => ipcRenderer.invoke('lc:host:revokeDevice', uid),
    grantWalletPoints: (input: unknown) => ipcRenderer.invoke('lc:host:grantWalletPoints', input),
    executeCommand: (cmd: string) => ipcRenderer.invoke('lc:host:executeCommand', cmd),
    updateServerConfig: (patch: unknown) => ipcRenderer.invoke('lc:host:updateServerConfig', patch),
    stageAppPreview: (html: string) => ipcRenderer.invoke('lc:host:stageAppPreview', html),
    publishCustomApp: (html: string) => ipcRenderer.invoke('lc:host:publishCustomApp', html),
    removeCustomApp: (appId: string) => ipcRenderer.invoke('lc:host:removeCustomApp', appId),
    resetCalibration: () => ipcRenderer.invoke('lc:host:resetCalibration'),
    approveSoftwareUpdate: (override?: unknown) =>
      ipcRenderer.invoke('lc:host:approveSoftwareUpdate', override),
    importUpdateManifest: () => ipcRenderer.invoke('lc:host:importUpdateManifest'),
    clearSoftwareUpdate: () => ipcRenderer.invoke('lc:host:clearSoftwareUpdate'),
  },
});
