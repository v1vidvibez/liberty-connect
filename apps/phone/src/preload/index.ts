import { contextBridge, ipcRenderer } from 'electron';

export interface PhoneRuntimeInfo {
  appId: 'phone';
  protocolVersion: number;
  userDataPath: string;
  sandbox: boolean;
  contextIsolation: boolean;
  nodeIntegration: boolean;
  headless: boolean;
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
      headless: Boolean(info.headless),
    };
  },
  phone: {
    windowAction: (action: 'minimize' | 'close') =>
      ipcRenderer.invoke('lc:phone:windowAction', action),
    setWindowFolded: (folded: boolean) => ipcRenderer.invoke('lc:phone:setWindowFolded', folded),
    setMousePassthrough: (ignore: boolean) =>
      ipcRenderer.send('lc:phone:setMousePassthrough', ignore),
    windowDragStart: () => ipcRenderer.send('lc:phone:windowDragStart'),
    windowDragMove: () => ipcRenderer.send('lc:phone:windowDragMove'),
    windowDragEnd: () => ipcRenderer.send('lc:phone:windowDragEnd'),
    getSnapshot: () => ipcRenderer.invoke('lc:phone:getSnapshot'),
    completeOnboarding: (input: unknown) => ipcRenderer.invoke('lc:phone:completeOnboarding', input),
    unlockPin: (pin: string) => ipcRenderer.invoke('lc:phone:unlockPin', pin),
    lock: () => ipcRenderer.invoke('lc:phone:lock'),
    updatePreferences: (patch: unknown) => ipcRenderer.invoke('lc:phone:updatePreferences', patch),
    updateHomeLayout: (layout: unknown) => ipcRenderer.invoke('lc:phone:updateHomeLayout', layout),
    setCaptureConsent: (granted: boolean) => ipcRenderer.invoke('lc:phone:setCaptureConsent', granted),
    listCaptureSources: () => ipcRenderer.invoke('lc:phone:listCaptureSources'),
    savePhotoBytes: (input: unknown) => ipcRenderer.invoke('lc:phone:savePhotoBytes', input),
    mutateMedia: (input: unknown) => ipcRenderer.invoke('lc:phone:mutateMedia', input),
    exportMedia: (mediaId: string) => ipcRenderer.invoke('lc:phone:exportMedia', mediaId),
    sendMessage: (input: unknown) => ipcRenderer.invoke('lc:phone:sendMessage', input),
    toggleThreadMute: (threadId: string) => ipcRenderer.invoke('lc:phone:toggleThreadMute', threadId),
    startCall: (input: unknown) => ipcRenderer.invoke('lc:phone:startCall', input),
    transitionCall: (input: unknown) => ipcRenderer.invoke('lc:phone:transitionCall', input),
    create911: (input: unknown) => ipcRenderer.invoke('lc:phone:create911', input),
    add911Message: (input: unknown) => ipcRenderer.invoke('lc:phone:add911Message', input),
    upsertContact: (input: unknown) => ipcRenderer.invoke('lc:phone:upsertContact', input),
    deleteContact: (id: string) => ipcRenderer.invoke('lc:phone:deleteContact', id),
    upsertNote: (input: unknown) => ipcRenderer.invoke('lc:phone:upsertNote', input),
    deleteNote: (id: string) => ipcRenderer.invoke('lc:phone:deleteNote', id),
    addCalendarEvent: (input: unknown) => ipcRenderer.invoke('lc:phone:addCalendarEvent', input),
    deleteCalendarEvent: (id: string) => ipcRenderer.invoke('lc:phone:deleteCalendarEvent', id),
    addReminder: (input: unknown) => ipcRenderer.invoke('lc:phone:addReminder', input),
    toggleReminder: (id: string) => ipcRenderer.invoke('lc:phone:toggleReminder', id),
    deleteReminder: (id: string) => ipcRenderer.invoke('lc:phone:deleteReminder', id),
    markAllNotificationsRead: () => ipcRenderer.invoke('lc:phone:markAllNotificationsRead'),
    transferPoints: (input: unknown) => ipcRenderer.invoke('lc:phone:transferPoints', input),
    installCustomApp: (html: string) => ipcRenderer.invoke('lc:phone:installCustomApp', html),
    removeCustomApp: (appId: string) => ipcRenderer.invoke('lc:phone:removeCustomApp', appId),
    setCustomAppStorage: (input: unknown) => ipcRenderer.invoke('lc:phone:setCustomAppStorage', input),
    exportBackup: () => ipcRenderer.invoke('lc:phone:exportBackup'),
    importBackup: (json: string) => ipcRenderer.invoke('lc:phone:importBackup', json),
    savePairing: (input: unknown) => ipcRenderer.invoke('lc:phone:savePairing', input),
    joinServer: (input: unknown) => ipcRenderer.invoke('lc:phone:joinServer', input),
    importCustomAppFile: () => ipcRenderer.invoke('lc:phone:importCustomAppFile'),
    checkSoftwareUpdate: () => ipcRenderer.invoke('lc:phone:checkSoftwareUpdate'),
    installSoftwareUpdate: () => ipcRenderer.invoke('lc:phone:installSoftwareUpdate'),
  },
});
