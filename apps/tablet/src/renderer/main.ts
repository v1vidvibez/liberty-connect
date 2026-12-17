interface TabletBridge {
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

async function boot(): Promise<void> {
  const statusEl = document.getElementById('status');
  const bridge = (window as unknown as { libertyConnect?: TabletBridge }).libertyConnect;
  if (!bridge) {
    if (statusEl) statusEl.textContent = 'Bridge unavailable';
    return;
  }
  const info = await bridge.getRuntimeInfo();
  if (statusEl) {
    statusEl.textContent = `Ready (${info.appId}, protocol v${info.protocolVersion})`;
  }
}

void boot();

export {};
