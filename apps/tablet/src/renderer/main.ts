interface LibertyConnectBridge {
  appId: string;
  getRuntimeInfo: () => Promise<{
    appId: string;
    protocolVersion: number;
    userDataPath: string;
    sandbox: boolean;
    contextIsolation: boolean;
    nodeIntegration: boolean;
  }>;
}

declare global {
  interface Window {
    libertyConnect?: LibertyConnectBridge;
  }
}

async function boot(): Promise<void> {
  const statusEl = document.getElementById('status');
  if (!window.libertyConnect) {
    if (statusEl) statusEl.textContent = 'Bridge unavailable';
    return;
  }
  const info = await window.libertyConnect.getRuntimeInfo();
  if (statusEl) {
    statusEl.textContent = `Ready (${info.appId}, protocol v${info.protocolVersion})`;
  }
}

void boot();

export {};
