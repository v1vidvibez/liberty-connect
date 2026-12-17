import { contextBridge, ipcRenderer } from 'electron';

export interface PhoneRuntimeInfo {
  appId: 'phone';
  protocolVersion: number;
  userDataPath: string;
  sandbox: boolean;
  contextIsolation: boolean;
  nodeIntegration: boolean;
}

contextBridge.exposeInMainWorld('libertyConnect', {
  appId: 'phone' as const,
  getRuntimeInfo: async (): Promise<PhoneRuntimeInfo> => {
    const info = (await ipcRenderer.invoke('lc:getRuntimeInfo')) as PhoneRuntimeInfo;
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
