import { contextBridge, ipcRenderer } from 'electron';

export interface TabletRuntimeInfo {
  appId: 'tablet';
  protocolVersion: number;
  userDataPath: string;
  sandbox: boolean;
  contextIsolation: boolean;
  nodeIntegration: boolean;
}

contextBridge.exposeInMainWorld('libertyConnect', {
  appId: 'tablet' as const,
  getRuntimeInfo: async (): Promise<TabletRuntimeInfo> => {
    const info = (await ipcRenderer.invoke('lc:getRuntimeInfo')) as TabletRuntimeInfo;
    return {
      appId: info.appId,
      protocolVersion: info.protocolVersion,
      userDataPath: info.userDataPath,
      sandbox: info.sandbox,
      contextIsolation: info.contextIsolation,
      nodeIntegration: info.nodeIntegration,
    };
  },
});
