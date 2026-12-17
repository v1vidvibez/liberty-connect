import { useCallback, useEffect, useState } from 'react';
import { ManagerDashboard } from './components/ManagerDashboard.js';
import { SetupWizard } from './components/SetupWizard.js';
import { getHostBridge, type HostSnapshotView } from './types.js';

export function App() {
  const [readyAppId, setReadyAppId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<HostSnapshotView | null>(null);
  const [showWizard, setShowWizard] = useState(false);

  const refresh = useCallback(async () => {
    const bridge = getHostBridge();
    if (!bridge) return;
    const next = await bridge.host.getSnapshot();
    setSnapshot(next);
    if (!next.wizardCompleted) {
      setShowWizard(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function boot() {
      const bridge = getHostBridge();
      if (!bridge) return;
      const info = await bridge.getRuntimeInfo();
      const snap = await bridge.host.getSnapshot();
      if (!active) return;
      setSnapshot(snap);
      setShowWizard(!snap.wizardCompleted);
      setReadyAppId(info.appId);
    }
    void boot();
    return () => {
      active = false;
    };
  }, []);

  const api = getHostBridge()?.host;

  return (
    <div className="lc-shell">
      <header className="lc-topbar">
        <div className="lc-brand">
          <div>
            <h1>Liberty Connect — Server Manager</h1>
            <p className="lc-subtitle">
              {snapshot?.serverConfig.serverName ?? 'Configure your server in seconds'}
            </p>
          </div>
        </div>
        <div className="lc-top-actions">
          <span
            className={`lc-badge ${snapshot?.firebaseConnected ? 'lc-badge-ok' : 'lc-badge-warn'}`}
          >
            {snapshot?.firebaseConnected ? 'Online' : 'Offline / Local'}
          </span>
          <span className="lc-badge">
            {snapshot?.pollingActive ? 'ER:LC Live' : 'ER:LC Standby'}
          </span>
          <button
            type="button"
            className="lc-btn lc-btn-secondary"
            onClick={() => setShowWizard((prev) => !prev)}
          >
            {showWizard ? 'Back to Manager' : 'Setup'}
          </button>
        </div>
      </header>

      <main className="lc-main">
        {snapshot && api ? (
          showWizard ? (
            <SetupWizard
              api={api}
              snapshot={snapshot}
              onRefresh={refresh}
              onClose={() => setShowWizard(false)}
            />
          ) : (
            <ManagerDashboard api={api} snapshot={snapshot} onRefresh={refresh} />
          )
        ) : (
          <div className="lc-card">Loading Liberty Connect...</div>
        )}
      </main>

      <footer className="lc-footer">
        <span id="status" data-app-ready={readyAppId ?? ''}>
          {readyAppId ? 'Connected' : 'Starting...'}
        </span>
        <span>Liberty Connect</span>
      </footer>
    </div>
  );
}
