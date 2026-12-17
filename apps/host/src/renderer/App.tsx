import { useCallback, useEffect, useState } from 'react';
import { ManagerDashboard } from './components/ManagerDashboard.js';
import { SetupWizard } from './components/SetupWizard.js';
import { getHostBridge, type HostSnapshotView } from './types.js';

export function App() {
  const [readyLabel, setReadyLabel] = useState('Initializing hardened shell...');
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
      if (!bridge) {
        if (active) setReadyLabel('Bridge unavailable');
        return;
      }
      const info = await bridge.getRuntimeInfo();
      const snap = await bridge.host.getSnapshot();
      if (!active) return;
      setSnapshot(snap);
      setShowWizard(!snap.wizardCompleted);
      setReadyLabel(`Ready (${info.appId}, protocol v${info.protocolVersion})`);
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
            <h1>Liberty Connect — Host Studio</h1>
            <p className="lc-subtitle">
              Host-Local Manager (loopback IPC only — never exposed remotely)
            </p>
          </div>
        </div>
        <div className="lc-top-actions">
          <span
            className={`lc-badge ${snapshot?.firebaseConnected ? 'lc-badge-ok' : 'lc-badge-warn'}`}
          >
            {snapshot?.firebaseConnected ? 'Firebase Connected' : 'Firebase Disconnected'}
          </span>
          <span className="lc-badge">
            {snapshot?.bridgeBanner ?? 'ER:LC Live Feed: Standby (Host closed)'}
          </span>
          <button
            type="button"
            className="lc-btn lc-btn-secondary"
            onClick={() => setShowWizard((prev) => !prev)}
          >
            {showWizard ? 'Back to Manager' : 'Setup Wizard'}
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
          <div className="lc-card">Loading Host Studio...</div>
        )}
      </main>

      <footer className="lc-footer">
        <span id="status">{readyLabel}</span>
        <span>Liberty Connect — Proprietary</span>
      </footer>
    </div>
  );
}
