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
});
