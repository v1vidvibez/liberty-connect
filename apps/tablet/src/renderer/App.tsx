import { useCallback, useEffect, useState } from 'react';
import type { RecordKind, UnitStatus } from '@liberty-connect/protocol';
import { LcBadge, LcButton, LcIcon } from '@liberty-connect/ui-kit';
import { AccessDeniedView } from './components/AccessDeniedView.js';
import { CadDispatchView } from './components/CadDispatchView.js';
import { CompactMapPanel } from './components/CompactMapPanel.js';
import { OfficerToolsView } from './components/OfficerToolsView.js';
import { RecordsBoloView } from './components/RecordsBoloView.js';
import { getTabletBridge, type TabletSnapshotView } from './types.js';

type TabletTab = 'dispatch' | 'records' | 'tools';

const UNIT_STATUSES: readonly UnitStatus[] = [
  'Available',
  'Busy',
  'En Route',
  'On Scene',
  'Transporting',
  'Report Writing',
  'Break',
  'Off Duty',
];

export function App() {
  const [readyAppId, setReadyAppId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<TabletSnapshotView | null>(null);
  const [tab, setTab] = useState<TabletTab>('dispatch');
  const [globalSearch, setGlobalSearch] = useState('');
  const [templateDraft, setTemplateDraft] = useState<{
    kind: RecordKind;
    title: string;
    subject: string;
    details: string;
  } | null>(null);

  const handleUpdate = useCallback((next: TabletSnapshotView) => {
    setSnapshot(next);
  }, []);

  useEffect(() => {
    let active = true;
    async function boot() {
      const bridge = getTabletBridge();
      if (!bridge) {
        return;
      }
      const info = await bridge.getRuntimeInfo();
      const snap = await bridge.tablet.getSnapshot();
      if (!active) return;
      setSnapshot(snap);
      setReadyAppId(info.appId);
    }
    void boot();
    return () => {
      active = false;
    };
  }, []);

  const bridge = getTabletBridge();
  const api = bridge?.tablet;
  const theme = snapshot?.theme ?? 'dark';
  const isPolice = snapshot?.role === 'police';

  return (
    <div className="lc-ui-root lc-mdt-shell" data-theme={theme}>
      <header className="lc-mdt-topbar">
        <div className="lc-mdt-brand">
          <LcIcon name={isPolice ? 'mdt' : 'fireEms'} size={22} />
          <div>
            <strong>
              Liberty Connect —{' '}
              {snapshot?.role === 'fire_ems'
                ? 'Fire / EMS Dispatch'
                : snapshot?.role === 'police'
                  ? 'Police / Sheriff MDT'
                  : 'Responder Tablet'}
            </strong>
            <div className="lc-mdt-muted">
              {snapshot?.username ?? 'Tablet'} •{' '}
              {snapshot?.hostStatus.status === 'live' ? 'Host Live' : 'Host Offline (Still Works)'}
            </div>
          </div>
        </div>

        {snapshot && !snapshot.accessDenied && api && (
          <div className="lc-mdt-controls">
            <input
              aria-label="Global CAD and Records search"
              className="lc-mdt-input"
              placeholder="Quick search calls, plates, names..."
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
            />
            <label className="lc-mdt-row">
              <span className="lc-mdt-muted">Unit Status (Companion-only):</span>
              <select
                aria-label="Unit Status (Companion-only)"
                className="lc-mdt-select"
                value={snapshot.unitStatus}
                onChange={async (e) =>
                  handleUpdate(await api.setUnitStatus(e.target.value as UnitStatus))
                }
              >
                {UNIT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s} (Companion-only)
                  </option>
                ))}
              </select>
            </label>
            <LcButton
              variant="secondary"
              aria-label="Toggle Theme"
              onClick={async () =>
                handleUpdate(await api.setTheme(theme === 'dark' ? 'light' : 'dark'))
              }
            >
              <LcIcon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
            </LcButton>
          </div>
        )}
      </header>

      {!snapshot || !api ? (
        <main className="lc-mdt-main">Loading Liberty Connect Tablet...</main>
      ) : snapshot.accessDenied ? (
        <main className="lc-mdt-main">
          <AccessDeniedView api={api} snapshot={snapshot} onUpdate={handleUpdate} />
        </main>
      ) : (
        <div className="lc-mdt-body">
          <nav className="lc-mdt-nav" aria-label="MDT navigation">
            <LcButton
              variant={tab === 'dispatch' ? 'primary' : 'secondary'}
              data-testid="tab-dispatch"
              onClick={() => setTab('dispatch')}
            >
              <LcIcon name="emergency911" size={16} />
              CAD Dispatch
            </LcButton>
            {isPolice && (
              <LcButton
                variant={tab === 'records' ? 'primary' : 'secondary'}
                data-testid="tab-records"
                onClick={() => setTab('records')}
              >
                <LcIcon name="shield" size={16} />
                Records &amp; BOLO
              </LcButton>
            )}
            <LcButton
              variant={tab === 'tools' ? 'primary' : 'secondary'}
              data-testid="tab-tools"
              onClick={() => setTab('tools')}
            >
              <LcIcon name="mdt" size={16} />
              {isPolice ? 'Officer Tools' : 'Responder Tools'}
            </LcButton>
            <LcBadge>{snapshot.role === 'police' ? 'Police / Sheriff' : 'Fire / EMS'}</LcBadge>
          </nav>

          <main className="lc-mdt-main">
            {tab === 'dispatch' && (
              <CadDispatchView
                api={api}
                snapshot={snapshot}
                globalSearch={globalSearch}
                onUpdate={handleUpdate}
              />
            )}
            {tab === 'records' && isPolice && (
              <RecordsBoloView
                api={api}
                snapshot={snapshot}
                globalSearch={globalSearch}
                draftFromTemplate={templateDraft}
                onClearDraft={() => setTemplateDraft(null)}
                onUpdate={handleUpdate}
              />
            )}
            {tab === 'tools' && (
              <OfficerToolsView
                api={api}
                snapshot={snapshot}
                onUseTemplate={(draft) => {
                  setTemplateDraft(draft);
                  setTab('records');
                }}
                onUpdate={handleUpdate}
              />
            )}
          </main>

          <aside className="lc-mdt-map-rail" aria-label="Embedded tactical map">
            <CompactMapPanel snapshot={snapshot} />
          </aside>
        </div>
      )}

      <footer className="lc-mdt-footer">
        <span id="status" data-app-ready={readyAppId ?? ''}>
          {readyAppId ? 'Connected' : 'Starting...'}
        </span>
        <span>Liberty Connect Tablet MDT</span>
      </footer>
    </div>
  );
}
