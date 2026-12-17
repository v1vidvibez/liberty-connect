import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RecordKind, UnitStatus } from '@liberty-connect/protocol';
import { LcIcon } from '@liberty-connect/ui-kit';
import { AccessDeniedView } from './components/AccessDeniedView.js';
import { CadDispatchView, type DispatchFilterMode } from './components/CadDispatchView.js';
import { CompactMapPanel } from './components/CompactMapPanel.js';
import {
  AGENCY_META,
  DeptIcon,
  MdtGlyph,
  type ActiveAgency,
  type MdtGlyphName,
} from './components/DeptIcons.js';
import { OfficerToolsView, type ToolsSectionFocus } from './components/OfficerToolsView.js';
import { RecordsBoloView } from './components/RecordsBoloView.js';
import { getTabletBridge, type TabletSnapshotView } from './types.js';

type TabletTab = 'dispatch' | 'records' | 'tools';
type RibbonKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7' | 'F8' | 'F9' | 'F10' | 'F12';

export type SearchMatchMode = 'partial' | 'exact';

export interface WorklistItem {
  id: string;
  kind: 'cad' | 'record';
  title: string;
  subtitle: string;
}

interface RibbonItem {
  fkey: RibbonKey;
  label: string;
  glyph: MdtGlyphName;
  policeOnly?: boolean;
  testId?: string;
}

const RIBBON_ITEMS: readonly RibbonItem[] = [
  { fkey: 'F1', label: 'Utilities', glyph: 'utilities', testId: 'tab-tools' },
  { fkey: 'F2', label: 'Messages', glyph: 'messages' },
  { fkey: 'F3', label: 'Person', glyph: 'person', policeOnly: true, testId: 'tab-records' },
  { fkey: 'F4', label: 'Vehicle', glyph: 'vehicle', policeOnly: true },
  { fkey: 'F5', label: 'BOLOs', glyph: 'bolo', policeOnly: true },
  { fkey: 'F6', label: 'Field Reports', glyph: 'reports', policeOnly: true },
  { fkey: 'F7', label: 'Dispatch', glyph: 'dispatch', testId: 'tab-dispatch' },
  { fkey: 'F8', label: 'Call Log', glyph: 'callLog' },
  { fkey: 'F9', label: 'Call History', glyph: 'callHistory' },
  { fkey: 'F10', label: 'Unit Status', glyph: 'unitStatus' },
  { fkey: 'F12', label: 'Mapping', glyph: 'mapping' },
];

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

function formatTopClock(date: Date): string {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatFooterStamp(date: Date): string {
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString()}`;
}

export function App() {
  const [readyAppId, setReadyAppId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<TabletSnapshotView | null>(null);
  const [tab, setTab] = useState<TabletTab>('dispatch');
  const [activeRibbon, setActiveRibbon] = useState<RibbonKey>('F7');
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMatchMode>('partial');
  const [dispatchFilter, setDispatchFilter] = useState<DispatchFilterMode>('all');
  const [recordsFilterKind, setRecordsFilterKind] = useState<'all' | RecordKind>('all');
  const [recordsDefaultKind, setRecordsDefaultKind] = useState<RecordKind>('bolo');
  const [toolsFocus, setToolsFocus] = useState<ToolsSectionFocus>('all');
  const [mapExpanded, setMapExpanded] = useState(false);
  const [worklistOpen, setWorklistOpen] = useState(false);
  const [worklist, setWorklist] = useState<WorklistItem[]>([]);
  const [emergencyNotice, setEmergencyNotice] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());
  const [templateDraft, setTemplateDraft] = useState<{
    kind: RecordKind;
    title: string;
    subject: string;
    details: string;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mapColumnRef = useRef<HTMLElement | null>(null);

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
      document.documentElement.dataset.headless = info.headless ? '1' : '0';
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

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const bridge = getTabletBridge();
  const api = bridge?.tablet;
  const theme = snapshot?.theme ?? 'dark';
  const isPolice = snapshot?.role === 'police';
  const isFireEms = snapshot?.role === 'fire_ems';

  // Automatic department icon & agency metadata derived strictly from signed-in server identity
  const activeAgency: ActiveAgency = useMemo(() => {
    if (!snapshot || !snapshot.signedIn || snapshot.accessDenied) {
      return 'civilian';
    }
    return snapshot.agency;
  }, [snapshot]);

  const agencyMeta = AGENCY_META[activeAgency];

  const activateRibbonKey = useCallback(
    (fkey: RibbonKey) => {
      if (!snapshot || !snapshot.signedIn || snapshot.accessDenied) return;
      if ((fkey === 'F3' || fkey === 'F4' || fkey === 'F5' || fkey === 'F6') && !isPolice) {
        return;
      }

      if (fkey === 'F12') {
        setMapExpanded((prev) => !prev);
        mapColumnRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }

      setActiveRibbon(fkey);
      switch (fkey) {
        case 'F1':
          setTab('tools');
          setToolsFocus('all');
          break;
        case 'F2':
          setTab('tools');
          setToolsFocus('messages');
          break;
        case 'F3':
          setTab('records');
          setRecordsFilterKind('all');
          setRecordsDefaultKind('person');
          break;
        case 'F4':
          setTab('records');
          setRecordsFilterKind('vehicle');
          setRecordsDefaultKind('vehicle');
          break;
        case 'F5':
          setTab('records');
          setRecordsFilterKind('bolo');
          setRecordsDefaultKind('bolo');
          break;
        case 'F6':
          setTab('records');
          setRecordsFilterKind('report');
          setRecordsDefaultKind('report');
          break;
        case 'F7':
          setTab('dispatch');
          setDispatchFilter('all');
          break;
        case 'F8':
          setTab('dispatch');
          setDispatchFilter('active');
          break;
        case 'F9':
          setTab('dispatch');
          setDispatchFilter('cleared');
          break;
        case 'F10':
          setTab('tools');
          setToolsFocus('roster');
          break;
      }
    },
    [snapshot, isPolice],
  );

  // Real keyboard shortcut support for F1-F10 & F12
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'F1' ||
        e.key === 'F2' ||
        e.key === 'F3' ||
        e.key === 'F4' ||
        e.key === 'F5' ||
        e.key === 'F6' ||
        e.key === 'F7' ||
        e.key === 'F8' ||
        e.key === 'F9' ||
        e.key === 'F10' ||
        e.key === 'F12'
      ) {
        e.preventDefault();
        activateRibbonKey(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activateRibbonKey]);

  const addToWorklist = useCallback((item: WorklistItem) => {
    setWorklist((prev) => {
      if (prev.some((existing) => existing.id === item.id)) return prev;
      return [item, ...prev];
    });
    setWorklistOpen(true);
  }, []);

  const removeFromWorklist = useCallback((id: string) => {
    setWorklist((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleEmergencyTrigger = useCallback(async () => {
    if (!api || !snapshot) return;
    const activeInc =
      snapshot.incidents.find((i) => i.status !== 'resolved' && i.status !== 'closed') ??
      snapshot.incidents[0];
    if (activeInc) {
      const next = await api.advanceIncident({
        incidentId: activeInc.incidentId,
        action: 'request_assistance',
      });
      handleUpdate(next);
      setEmergencyNotice(
        `PRIORITY 10-33 ASSISTANCE SIGNALED — ${agencyMeta.code} ${snapshot.username} on "${activeInc.category}"`,
      );
    } else {
      setEmergencyNotice(
        `EMERGENCY ALERT ACTIVE — ${agencyMeta.code} ${snapshot.username} requesting immediate backup`,
      );
    }
  }, [api, snapshot, agencyMeta.code, handleUpdate]);

  const screenTitle = useMemo(() => {
    if (!snapshot) return 'Booting Terminal...';
    if (!snapshot.signedIn) return 'Responder Authentication Required';
    if (snapshot.accessDenied) return 'Restricted Responder Terminal';
    if (tab === 'dispatch') {
      return isFireEms ? 'Fire / EMS Dispatch' : 'CAD Dispatch';
    }
    if (tab === 'records') {
      if (activeRibbon === 'F4') return 'Vehicle & Plate Inquiry';
      if (activeRibbon === 'F5') return 'BOLO & Wants Inquiry';
      if (activeRibbon === 'F6') return 'Field Reports Inquiry';
      return 'Person & Records Inquiry';
    }
    return isPolice ? 'Officer Tools & Utilities' : 'Responder Tools & Utilities';
  }, [snapshot, tab, isFireEms, isPolice, activeRibbon]);

  const visibleRibbonItems = useMemo(
    () => RIBBON_ITEMS.filter((item) => !item.policeOnly || isPolice),
    [isPolice],
  );

  const activeCallCount = useMemo(
    () =>
      snapshot?.incidents.filter((i) => i.status !== 'resolved' && i.status !== 'closed').length ??
      0,
    [snapshot],
  );
  const pendingCallCount = useMemo(
    () => snapshot?.incidents.filter((i) => i.status === 'open').length ?? 0,
    [snapshot],
  );

  const hostLive = snapshot?.hostStatus.status === 'live';
  const unitLabel = snapshot?.callsign
    ? `${agencyMeta.code} • ${snapshot.callsign} (${snapshot.username})`
    : `${agencyMeta.code} • ${snapshot?.username ?? 'UNIT'}`;

  return (
    <div className="lc-ui-root lc-mdt-chassis" data-theme={theme}>
      <div className="lc-mdt-handle-ridge" aria-hidden="true" />

      <div className="lc-mdt-bezel">
        {/* Corner recessed hex screws */}
        <span className="lc-mdt-screw lc-mdt-screw-tl" aria-hidden="true" />
        <span className="lc-mdt-screw lc-mdt-screw-tr" aria-hidden="true" />
        <span className="lc-mdt-screw lc-mdt-screw-bl" aria-hidden="true" />
        <span className="lc-mdt-screw lc-mdt-screw-br" aria-hidden="true" />

        {/* Hardware Bezel Header Strip (Draggable Frameless Title Bar + LEDs + Rugged Window Controls) */}
        <div className="lc-mdt-bezel-top">
          <div className="lc-mdt-bezel-brand">
            <span className="lc-mdt-bezel-brand-main">LIBERTY CONNECT</span>
            <span className="lc-mdt-bezel-brand-sub">RUGGED MDT</span>
          </div>

          <div className="lc-mdt-bezel-right">
            <div className="lc-mdt-bezel-leds" aria-hidden="true">
              <span className="lc-mdt-led-group">
                <span className="lc-mdt-led lc-mdt-led-pwr" />
                PWR
              </span>
              <span className="lc-mdt-led-group">
                <span
                  className={`lc-mdt-led ${hostLive ? 'lc-mdt-led-link' : 'lc-mdt-led-link-standby'}`}
                />
                LINK
              </span>
            </div>

            {api && (
              <div className="lc-mdt-win-controls" aria-label="Window controls">
                <button
                  type="button"
                  className="lc-win-btn"
                  aria-label="Minimize MDT"
                  title="Minimize"
                  onClick={() => void api.windowAction('minimize')}
                >
                  —
                </button>
                <button
                  type="button"
                  className="lc-win-btn"
                  aria-label="Maximize MDT"
                  title="Maximize / Restore"
                  onClick={() => void api.windowAction('maximize')}
                >
                  □
                </button>
                <button
                  type="button"
                  className="lc-win-btn lc-win-btn-close"
                  aria-label="Close MDT"
                  title="Close"
                  onClick={() => void api.windowAction('close')}
                >
                  ×
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Recessed Active Display Screen */}
        <div className="lc-mdt-screen">
          <div className="lc-mdt-boot-scanline" aria-hidden="true" />

          {/* Top Status Header Bar */}
          <header className="lc-mdt-topbar">
            <div className="lc-mdt-topbar-left">
              <div
                className="lc-dept-icon-wrap"
                data-testid="dept-active-icon"
                data-agency={activeAgency}
                title={agencyMeta.fullName}
              >
                <DeptIcon agency={activeAgency} size={26} />
              </div>

              <div className="lc-mdt-role-title">
                <span className="lc-mdt-role-tag">{agencyMeta.roleTag}</span>
                <span className="lc-mdt-screen-title">{screenTitle}</span>
              </div>
            </div>

            <div className="lc-mdt-topbar-right">
              <span
                className={`lc-status-pill ${hostLive ? 'lc-status-pill-net' : 'lc-status-pill-local'}`}
              >
                {hostLive ? 'NET' : 'LOCAL'}
              </span>
              <span className="lc-status-pill lc-status-pill-agency">{agencyMeta.code}</span>
              <span className="lc-status-pill">{agencyMeta.channel}</span>
              <span className="lc-status-pill lc-status-pill-clock">{formatTopClock(now)}</span>

              {snapshot && snapshot.signedIn && !snapshot.accessDenied && api && (
                <>
                  <input
                    ref={searchInputRef}
                    aria-label="Global CAD and Records search"
                    className="lc-mdt-top-search"
                    placeholder="Quick search..."
                    value={globalSearch}
                    onChange={(e) => setGlobalSearch(e.target.value)}
                  />
                  <select
                    aria-label="Unit Status (Companion-only)"
                    className="lc-mdt-top-select"
                    value={snapshot.unitStatus}
                    onChange={async (e) =>
                      handleUpdate(await api.setUnitStatus(e.target.value as UnitStatus))
                    }
                  >
                    {UNIT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="lc-mdt-theme-btn"
                    aria-label="Toggle Theme"
                    title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    onClick={async () =>
                      handleUpdate(await api.setTheme(theme === 'dark' ? 'light' : 'dark'))
                    }
                  >
                    <LcIcon name={theme === 'dark' ? 'sun' : 'moon'} size={14} />
                  </button>
                  <button
                    type="button"
                    data-testid="tablet-sign-out"
                    className="lc-mdt-signout-btn"
                    onClick={async () => {
                      setEmergencyNotice(null);
                      setWorklist([]);
                      setWorklistOpen(false);
                      setTab('dispatch');
                      setActiveRibbon('F7');
                      handleUpdate(await api.signOut());
                    }}
                  >
                    Sign Out
                  </button>
                </>
              )}
            </div>
          </header>

          {/* Horizontal F-Key Ribbon Bar (Authorized Responders Only) */}
          {snapshot && snapshot.signedIn && !snapshot.accessDenied && api && (
            <nav className="lc-mdt-ribbon" aria-label="MDT F-Key navigation">
              {visibleRibbonItems.map((item) => {
                const isActive =
                  item.fkey === 'F12' ? mapExpanded : activeRibbon === item.fkey;
                return (
                  <button
                    key={item.fkey}
                    type="button"
                    data-testid={item.testId}
                    className={`lc-ribbon-btn ${isActive ? 'lc-ribbon-btn-active' : ''}`}
                    onClick={() => activateRibbonKey(item.fkey)}
                  >
                    <span className="lc-ribbon-icon">
                      <MdtGlyph name={item.glyph} size={17} />
                    </span>
                    <span className="lc-ribbon-label">{item.label}</span>
                    <span className="lc-ribbon-fkey">{item.fkey}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Main Body Area */}
          {!snapshot || !api ? (
            <main className="lc-mdt-denied-wrap">
              <div className="lc-mdt-card">Initializing Liberty Connect Rugged MDT...</div>
            </main>
          ) : !snapshot.signedIn || snapshot.accessDenied ? (
            <main className="lc-mdt-denied-wrap">
              <AccessDeniedView api={api} snapshot={snapshot} onUpdate={handleUpdate} />
            </main>
          ) : (
            <div className={`lc-mdt-body ${mapExpanded ? 'lc-mdt-body-map-expanded' : ''}`}>
              {/* Left Vertical Action Rail */}
              <aside className="lc-mdt-rail" aria-label="Quick actions rail">
                <button
                  type="button"
                  className="lc-rail-btn lc-rail-btn-refresh"
                  onClick={async () => handleUpdate(await api.getSnapshot())}
                >
                  <MdtGlyph name="refresh" size={16} />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  className="lc-rail-btn"
                  onClick={() => {
                    setGlobalSearch('');
                    searchInputRef.current?.focus();
                  }}
                >
                  <MdtGlyph name="search" size={15} />
                  <span>New Search</span>
                </button>

                <button
                  type="button"
                  className={`lc-rail-btn ${
                    tab === 'dispatch' && dispatchFilter === 'assigned' ? 'lc-rail-btn-active' : ''
                  }`}
                  onClick={() => {
                    setTab('dispatch');
                    setActiveRibbon('F7');
                    setDispatchFilter((prev) => (prev === 'assigned' ? 'all' : 'assigned'));
                  }}
                >
                  <MdtGlyph name="assigned" size={15} />
                  <span>Assigned</span>
                </button>

                {isPolice && (
                  <button
                    type="button"
                    className={`lc-rail-btn ${
                      tab === 'records' && activeRibbon === 'F6' ? 'lc-rail-btn-active' : ''
                    }`}
                    onClick={() => activateRibbonKey('F6')}
                  >
                    <MdtGlyph name="reports" size={15} />
                    <span>Reports</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`lc-rail-btn ${mapExpanded ? 'lc-rail-btn-active' : ''}`}
                  onClick={() => activateRibbonKey('F12')}
                >
                  <MdtGlyph name="mapping" size={15} />
                  <span>Map</span>
                </button>

                <button
                  type="button"
                  className="lc-rail-btn"
                  onClick={() => {
                    setGlobalSearch('');
                    setDispatchFilter('all');
                    setRecordsFilterKind('all');
                  }}
                >
                  <MdtGlyph name="clear" size={15} />
                  <span>Clear List</span>
                </button>

                <div className="lc-rail-spacer" />

                <button
                  type="button"
                  className={`lc-rail-btn lc-rail-btn-emergency ${
                    emergencyNotice ? 'lc-rail-btn-emergency-active' : ''
                  }`}
                  onClick={() => void handleEmergencyTrigger()}
                >
                  <MdtGlyph name="emergency" size={16} />
                  <span>Emergency</span>
                </button>
              </aside>

              {/* Center Navy-Slate Workspace */}
              <main className="lc-mdt-workspace">
                {emergencyNotice && (
                  <div className="lc-mdt-emergency-strip" role="alert">
                    <span>{emergencyNotice}</span>
                    <button
                      type="button"
                      className="lc-mdt-btn lc-mdt-btn-danger"
                      onClick={() => setEmergencyNotice(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <div key={tab} className="lc-mdt-view-transition">
                  {tab === 'dispatch' && (
                    <CadDispatchView
                      api={api}
                      snapshot={snapshot}
                      globalSearch={globalSearch}
                      searchMode={searchMode}
                      onSearchModeChange={setSearchMode}
                      dispatchFilter={dispatchFilter}
                      onClearSearch={() => {
                        setGlobalSearch('');
                        setDispatchFilter('all');
                      }}
                      onAddToWorklist={addToWorklist}
                      onUpdate={handleUpdate}
                    />
                  )}

                  {tab === 'records' && isPolice && (
                    <RecordsBoloView
                      api={api}
                      snapshot={snapshot}
                      globalSearch={globalSearch}
                      searchMode={searchMode}
                      onSearchModeChange={setSearchMode}
                      filterKind={recordsFilterKind}
                      onFilterKindChange={setRecordsFilterKind}
                      defaultCreateKind={recordsDefaultKind}
                      draftFromTemplate={templateDraft}
                      onClearDraft={() => setTemplateDraft(null)}
                      onAddToWorklist={addToWorklist}
                      onUpdate={handleUpdate}
                    />
                  )}

                  {tab === 'tools' && (
                    <OfficerToolsView
                      api={api}
                      snapshot={snapshot}
                      sectionFocus={toolsFocus}
                      onUseTemplate={(draft) => {
                        setTemplateDraft(draft);
                        setTab('records');
                        setActiveRibbon('F3');
                        setRecordsFilterKind('all');
                      }}
                      onUpdate={handleUpdate}
                    />
                  )}
                </div>

                {/* Vertical Royal-Blue Right-Edge SESSION WORKLIST Tab & Slide-Out Drawer */}
                <button
                  type="button"
                  className="lc-worklist-tab"
                  aria-expanded={worklistOpen}
                  onClick={() => setWorklistOpen((prev) => !prev)}
                >
                  SESSION WORKLIST ({worklist.length})
                </button>

                {worklistOpen && (
                  <aside className="lc-worklist-drawer" aria-label="Session Worklist">
                    <div className="lc-panel-header">
                      <span>SESSION WORKLIST</span>
                      <button
                        type="button"
                        className="lc-mdt-btn"
                        onClick={() => setWorklistOpen(false)}
                      >
                        ×
                      </button>
                    </div>
                    <div className="lc-worklist-body">
                      {worklist.length === 0 ? (
                        <div className="lc-mdt-muted">
                          Pin CAD calls or Records here during shift for rapid recall.
                        </div>
                      ) : (
                        worklist.map((w) => (
                          <div key={w.id} className="lc-worklist-item">
                            <div>
                              <strong>{w.title}</strong>
                              <div className="lc-mdt-muted">{w.subtitle}</div>
                            </div>
                            <button
                              type="button"
                              className="lc-mdt-btn"
                              onClick={() => removeFromWorklist(w.id)}
                            >
                              ×
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </aside>
                )}
              </main>

              {/* Embedded Tactical Map Column */}
              <aside
                ref={mapColumnRef}
                className="lc-mdt-map-column"
                aria-label="Embedded tactical map"
              >
                <CompactMapPanel snapshot={snapshot} />
              </aside>
            </div>
          )}

          {/* Crisp Light/White Bottom Status Bar */}
          <footer className="lc-mdt-statusbar">
            <div className="lc-statusbar-group">
              <span className="lc-statusbar-conn">
                <span
                  className={`lc-statusbar-dot ${
                    hostLive || snapshot?.firebaseConnected
                      ? 'lc-statusbar-dot-ok'
                      : 'lc-statusbar-dot-warn'
                  }`}
                />
                {hostLive || snapshot?.firebaseConnected ? 'REALTIME CONNECTED' : 'HOST STANDBY'}
              </span>
              <span className="lc-statusbar-sep">|</span>
              <span>
                {unitLabel} — {snapshot?.unitStatus ?? 'Standby'}
              </span>
              <span className="lc-statusbar-sep">|</span>
              <span
                className={
                  snapshot?.calibration.verified
                    ? 'lc-statusbar-gps-ok'
                    : 'lc-statusbar-gps-stale'
                }
              >
                GPS {snapshot?.calibration.verified ? 'LOCKED' : 'UNVERIFIED'}
              </span>
              <span className="lc-statusbar-sep">|</span>
              <span>
                CFS ACT: {activeCallCount} • PEND: {pendingCallCount}
              </span>
            </div>

            <div className="lc-statusbar-group">
              <span id="status" data-app-ready={readyAppId ?? ''} className="lc-statusbar-muted">
                {readyAppId ? 'MDT READY' : 'BOOTING...'}
              </span>
              <span className="lc-statusbar-sep">|</span>
              <span>{formatFooterStamp(now)}</span>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
