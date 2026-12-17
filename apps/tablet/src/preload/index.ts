import { contextBridge, ipcRenderer } from 'electron';

export interface TabletRuntimeInfo {
  appId: 'tablet';
  protocolVersion: number;
  userDataPath: string;
  sandbox: boolean;
  contextIsolation: boolean;
  nodeIntegration: boolean;
  headless: boolean;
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
      headless: Boolean(info.headless),
    };
  },
  tablet: {
    getSnapshot: () => ipcRenderer.invoke('lc:tablet:getSnapshot'),
    setTheme: (theme: 'dark' | 'light') => ipcRenderer.invoke('lc:tablet:setTheme', theme),
    setUnitStatus: (status: string) => ipcRenderer.invoke('lc:tablet:setUnitStatus', status),
    advanceIncident: (input: unknown) => ipcRenderer.invoke('lc:tablet:advanceIncident', input),
    attachPrivateNote: (input: unknown) => ipcRenderer.invoke('lc:tablet:attachPrivateNote', input),
    addIncidentMessage: (input: unknown) => ipcRenderer.invoke('lc:tablet:addIncidentMessage', input),
    setMapDestination: (pin: unknown) => ipcRenderer.invoke('lc:tablet:setMapDestination', pin),
    createRecord: (input: unknown) => ipcRenderer.invoke('lc:tablet:createRecord', input),
    updateRecord: (input: unknown) => ipcRenderer.invoke('lc:tablet:updateRecord', input),
    archiveRecord: (input: unknown) => ipcRenderer.invoke('lc:tablet:archiveRecord', input),
    deleteRecord: (recordId: string) => ipcRenderer.invoke('lc:tablet:deleteRecord', recordId),
    addShiftNote: (text: string) => ipcRenderer.invoke('lc:tablet:addShiftNote', text),
    sendQuickDm: (input: unknown) => ipcRenderer.invoke('lc:tablet:sendQuickDm', input),
    submitCommand: (cmd: string) => ipcRenderer.invoke('lc:tablet:submitCommand', cmd),
    confirmCommandEffect: (receiptId: string) =>
      ipcRenderer.invoke('lc:tablet:confirmCommandEffect', receiptId),
    savePairing: (input: unknown) => ipcRenderer.invoke('lc:tablet:savePairing', input),
    joinServer: (input: unknown) => ipcRenderer.invoke('lc:tablet:joinServer', input),
    signOut: () => ipcRenderer.invoke('lc:tablet:signOut'),
    windowAction: (action: 'minimize' | 'maximize' | 'close') =>
      ipcRenderer.invoke('lc:tablet:windowAction', action),
  },
});
