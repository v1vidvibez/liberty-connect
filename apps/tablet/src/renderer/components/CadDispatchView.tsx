import { useState } from 'react';
import type { SearchMatchMode, WorklistItem } from '../App.js';
import type { CadIncidentView, TabletBridgeApi, TabletSnapshotView } from '../types.js';
import { MdtGlyph } from './DeptIcons.js';

export type DispatchFilterMode = 'all' | 'active' | 'assigned' | 'cleared';

function matchesQuery(text: string, query: string, mode: SearchMatchMode): boolean {
  if (!query) return true;
  const hay = text.toLowerCase();
  return mode === 'exact' ? hay === query : hay.includes(query);
}

export function CadDispatchView({
  api,
  snapshot,
  globalSearch,
  searchMode,
  onSearchModeChange,
  dispatchFilter,
  onClearSearch,
  onAddToWorklist,
  onUpdate,
}: {
  api: TabletBridgeApi;
  snapshot: TabletSnapshotView;
  globalSearch: string;
  searchMode: SearchMatchMode;
  onSearchModeChange: (mode: SearchMatchMode) => void;
  dispatchFilter: DispatchFilterMode;
  onClearSearch: () => void;
  onAddToWorklist: (item: WorklistItem) => void;
  onUpdate: (next: TabletSnapshotView) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(
    snapshot.incidents[0]?.incidentId ?? null,
  );
  const [noteText, setNoteText] = useState('');
  const [chatText, setChatText] = useState('');
  const [localCategoryQuery, setLocalCategoryQuery] = useState('');
  const [localReporterQuery, setLocalReporterQuery] = useState('');

  const gq = globalSearch.trim().toLowerCase();
  const cq = localCategoryQuery.trim().toLowerCase();
  const rq = localReporterQuery.trim().toLowerCase();

  const filtered = snapshot.incidents.filter((inc) => {
    if (dispatchFilter === 'active' && (inc.status === 'resolved' || inc.status === 'closed')) {
      return false;
    }
    if (dispatchFilter === 'cleared' && inc.status !== 'resolved' && inc.status !== 'closed') {
      return false;
    }
    if (dispatchFilter === 'assigned' && inc.assignedUnitUid !== snapshot.uid) {
      return false;
    }
    if (
      gq &&
      !(
        matchesQuery(inc.category, gq, searchMode) ||
        matchesQuery(inc.description, gq, searchMode) ||
        matchesQuery(inc.reporterUsername, gq, searchMode)
      )
    ) {
      return false;
    }
    if (cq && !matchesQuery(inc.category, cq, searchMode)) return false;
    if (rq && !matchesQuery(inc.reporterUsername, rq, searchMode)) return false;
    return true;
  });

  const activeCalls = snapshot.incidents.filter(
    (i) => i.status !== 'resolved' && i.status !== 'closed',
  );
  const clearedCalls = snapshot.incidents.filter(
    (i) => i.status === 'resolved' || i.status === 'closed',
  );
  const highPriority = activeCalls.filter((i) => i.priority !== 'routine' || i.assistanceRequested);
  const pendingAck = activeCalls.filter((i) => i.status === 'open');

  const selected: CadIncidentView | null =
    filtered.find((i) => i.incidentId === selectedId) ?? filtered[0] ?? null;

  const sectionLabel =
    dispatchFilter === 'assigned'
      ? 'ASSIGNED INCIDENTS'
      : dispatchFilter === 'active'
        ? 'ACTIVE CALL LOG'
        : dispatchFilter === 'cleared'
          ? 'CALL HISTORY'
          : 'DISPATCH QUEUE';

  return (
    <div className="lc-mdt-view">
      {/* Section Header with Amber Vertical Accent & PARTIAL/EXACT Toggle */}
      <div className="lc-section-header">
        <div className="lc-section-title-group">
          <span className="lc-amber-stripe" aria-hidden="true" />
          <span className="lc-section-title">{sectionLabel}</span>
          <span className="lc-section-subtitle">
            Role-scoped CAD feed • realtime dispatch • audit logged
          </span>
        </div>
        <div className="lc-mode-toggle" role="group" aria-label="Search matching mode">
          <button
            type="button"
            className={`lc-mode-pill ${searchMode === 'partial' ? 'lc-mode-pill-active' : ''}`}
            onClick={() => onSearchModeChange('partial')}
          >
            PARTIAL
          </button>
          <button
            type="button"
            className={`lc-mode-pill ${searchMode === 'exact' ? 'lc-mode-pill-active' : ''}`}
            onClick={() => onSearchModeChange('exact')}
          >
            EXACT
          </button>
        </div>
      </div>

      {/* Compact Metrics Bar */}
      <div className="lc-mdt-stats-strip" aria-label="Dispatch summary">
        <div className="lc-mdt-stat-box">
          <span className="lc-mdt-stat-label">Active Calls</span>
          <span className="lc-mdt-stat-val">{activeCalls.length}</span>
        </div>
        <div className="lc-mdt-stat-box">
          <span className="lc-mdt-stat-label">High Pri / Assist</span>
          <span className="lc-mdt-stat-val">{highPriority.length}</span>
        </div>
        <div className="lc-mdt-stat-box">
          <span className="lc-mdt-stat-label">Pending Ack</span>
          <span className="lc-mdt-stat-val">{pendingAck.length}</span>
        </div>
        <div className="lc-mdt-stat-box">
          <span className="lc-mdt-stat-label">Cleared</span>
          <span className="lc-mdt-stat-val">{clearedCalls.length}</span>
        </div>
      </div>

      {/* Master-Detail Split Workspace */}
      <div className="lc-master-detail">
        {/* Left CAD Returns Panel */}
        <section className="lc-returns-panel" aria-label="CAD returns">
          <div className="lc-panel-header">
            <span>CAD RETURNS</span>
            <span className="lc-panel-count">
              {filtered.length} {filtered.length === 1 ? 'result' : 'results'}
            </span>
          </div>
          <div className="lc-returns-list">
            {filtered.length === 0 ? (
              <div className="lc-detail-panel">
                <span className="lc-mdt-muted">
                  No matching CAD calls in this view. Adjust filters or wait for 911 intake.
                </span>
              </div>
            ) : (
              filtered.map((inc) => {
                const isSelected = selected?.incidentId === inc.incidentId;
                return (
                  <button
                    key={inc.incidentId}
                    type="button"
                    data-testid={`select-inc-${inc.incidentId}`}
                    className={`lc-return-item ${isSelected ? 'lc-return-item-selected' : ''}`}
                    onClick={() => setSelectedId(inc.incidentId)}
                  >
                    <div className="lc-return-title">
                      <span>{inc.category}</span>
                      <span>{inc.priority.toUpperCase()}</span>
                    </div>
                    <div className="lc-return-meta">
                      <span>{inc.reporterUsername}</span>
                      <span>{inc.status.toUpperCase()}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Structured Detail Panel */}
        <section className="lc-detail-panel" data-testid="cad-detail-panel">
          {!selected ? (
            <div className="lc-mdt-muted">Select a CAD return on the left to inspect details.</div>
          ) : (
            <>
              <div className="lc-detail-head">
                <div>
                  <div className="lc-detail-name">CAD Detail: {selected.category}</div>
                  <div className="lc-detail-sub">
                    CALL #{selected.incidentId.slice(0, 8)} — {selected.targetService.toUpperCase()}{' '}
                    CAD AUTHORIZED RETURN
                  </div>
                </div>
                <div className="lc-detail-actions-top">
                  <span
                    data-testid="cad-selected-status"
                    className={`lc-status-code ${
                      selected.status === 'resolved' || selected.status === 'closed'
                        ? 'lc-status-code-ok'
                        : selected.priority === 'critical'
                          ? 'lc-status-code-danger'
                          : ''
                    }`}
                  >
                    {selected.status}
                  </span>
                  <button
                    type="button"
                    className="lc-mdt-btn lc-mdt-btn-amber"
                    onClick={() =>
                      onAddToWorklist({
                        id: `cad-${selected.incidentId}`,
                        kind: 'cad',
                        title: selected.category,
                        subtitle: `${selected.priority.toUpperCase()} • ${selected.status}`,
                      })
                    }
                  >
                    <MdtGlyph name="worklist" size={13} />
                    Add to Worklist
                  </button>
                </div>
              </div>

              {/* Crimson Danger Flag & Amber Alert Banners (matching screenshot) */}
              {(selected.assistanceRequested || selected.priority === 'critical') && (
                <div className="lc-mdt-row">
                  {selected.assistanceRequested && (
                    <div className="lc-flag-danger-card">
                      <span className="lc-flag-danger-title">10-33 Assistance Requested</span>
                      <span className="lc-flag-danger-sub">Safety — Backup Unit Needed</span>
                    </div>
                  )}
                  {selected.priority === 'critical' && (
                    <div className="lc-flag-danger-card">
                      <span className="lc-flag-danger-title">Critical Priority</span>
                      <span className="lc-flag-danger-sub">Immediate Code-3 Response</span>
                    </div>
                  )}
                </div>
              )}

              <div className="lc-mdt-banner-warn">
                <span>
                  DISPATCH NARRATIVE: {selected.description}
                </span>
                <span>{selected.priority.toUpperCase()}</span>
              </div>

              {/* 3-Column Structured Metadata Grid */}
              <div className="lc-meta-grid-3">
                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">Caller &amp; Intake</div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Reporter</span>
                    <span className="lc-meta-v">{selected.reporterUsername}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Service</span>
                    <span className="lc-meta-v">{selected.targetService.toUpperCase()}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Logged</span>
                    <span className="lc-meta-v">
                      {new Date(selected.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                </div>

                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">Unit &amp; Location</div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Assigned</span>
                    <span className="lc-meta-v">{selected.assignedUnitName ?? 'Unassigned'}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Map Pin</span>
                    <span className="lc-meta-v">
                      {selected.pin
                        ? `${Math.round(selected.pin.u)}, ${Math.round(selected.pin.v)}`
                        : 'Pending'}
                    </span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Updated</span>
                    <span className="lc-meta-v">
                      {new Date(selected.updatedAt).toLocaleTimeString()}
                    </span>
                  </div>
                </div>

                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">Linked Activity</div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">RP Notes</span>
                    <span className="lc-meta-v">{selected.privateNotes.length}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Chat Log</span>
                    <span className="lc-meta-v">{selected.messages.length}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Audit Trail</span>
                    <span className="lc-meta-v">{selected.auditTrail.length}</span>
                  </div>
                </div>
              </div>

              {/* Responder Workflow Action Bar */}
              <div className="lc-mdt-btn-row">
                <button
                  type="button"
                  className="lc-mdt-btn"
                  onClick={async () =>
                    onUpdate(
                      await api.advanceIncident({
                        incidentId: selected.incidentId,
                        action: 'acknowledge',
                      }),
                    )
                  }
                >
                  Acknowledge
                </button>
                <button
                  type="button"
                  className="lc-mdt-btn lc-mdt-btn-blue"
                  onClick={async () =>
                    onUpdate(
                      await api.advanceIncident({
                        incidentId: selected.incidentId,
                        action: 'accept',
                      }),
                    )
                  }
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="lc-mdt-btn"
                  onClick={async () =>
                    onUpdate(
                      await api.advanceIncident({
                        incidentId: selected.incidentId,
                        action: 'en_route',
                      }),
                    )
                  }
                >
                  En Route
                </button>
                <button
                  type="button"
                  className="lc-mdt-btn"
                  onClick={async () =>
                    onUpdate(
                      await api.advanceIncident({
                        incidentId: selected.incidentId,
                        action: 'on_scene',
                      }),
                    )
                  }
                >
                  On Scene
                </button>
                <button
                  type="button"
                  className="lc-mdt-btn lc-mdt-btn-danger"
                  onClick={async () =>
                    onUpdate(
                      await api.advanceIncident({
                        incidentId: selected.incidentId,
                        action: 'request_assistance',
                      }),
                    )
                  }
                >
                  Request Assistance
                </button>
                <button
                  type="button"
                  className="lc-mdt-btn lc-mdt-btn-amber"
                  onClick={async () => {
                    const dest = selected.pin
                      ? {
                          u: selected.pin.u,
                          v: selected.pin.v,
                          label: selected.pin.label ?? selected.category,
                        }
                      : { u: 1040, v: 1040, label: selected.category };
                    onUpdate(await api.setMapDestination(dest));
                  }}
                >
                  Push to Map
                </button>
                <button
                  type="button"
                  className="lc-mdt-btn lc-mdt-btn-green"
                  onClick={async () =>
                    onUpdate(
                      await api.advanceIncident({
                        incidentId: selected.incidentId,
                        action: 'resolve',
                      }),
                    )
                  }
                >
                  Resolve
                </button>
                <button
                  type="button"
                  className="lc-mdt-btn"
                  onClick={async () =>
                    onUpdate(
                      await api.advanceIncident({
                        incidentId: selected.incidentId,
                        action: 'close',
                      }),
                    )
                  }
                >
                  Close
                </button>
              </div>

              {/* Private RP Notes & Incident Chat Split */}
              <div className="lc-mdt-panel-grid">
                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">
                    Private RP Notes ({selected.privateNotes.length})
                  </div>
                  <div className="lc-log-list">
                    {selected.privateNotes.map((n) => (
                      <div key={n.id} className="lc-log-entry">
                        [{new Date(n.createdAt).toLocaleTimeString()}] {n.authorUsername}: {n.body}
                      </div>
                    ))}
                  </div>
                  <div className="lc-mdt-row">
                    <input
                      aria-label="Private RP note"
                      className="lc-mdt-input"
                      placeholder="Attach private responder RP note..."
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                    />
                    <button
                      type="button"
                      className="lc-mdt-btn lc-mdt-btn-blue"
                      onClick={async () => {
                        if (!noteText.trim()) return;
                        const next = await api.attachPrivateNote({
                          incidentId: selected.incidentId,
                          body: noteText,
                        });
                        setNoteText('');
                        onUpdate(next);
                      }}
                    >
                      Attach Note
                    </button>
                  </div>
                </div>

                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">
                    Incident Chat ({selected.messages.length})
                  </div>
                  <div className="lc-log-list">
                    {selected.messages.map((m) => (
                      <div key={m.msgId} className="lc-log-entry">
                        <strong>{m.senderUsername}:</strong> {m.body}
                      </div>
                    ))}
                  </div>
                  <div className="lc-mdt-row">
                    <input
                      aria-label="Incident chat message"
                      className="lc-mdt-input"
                      placeholder="Message caller / responders..."
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                    />
                    <button
                      type="button"
                      className="lc-mdt-btn"
                      onClick={async () => {
                        if (!chatText.trim()) return;
                        const next = await api.addIncidentMessage({
                          incidentId: selected.incidentId,
                          body: chatText,
                        });
                        setChatText('');
                        onUpdate(next);
                      }}
                    >
                      Send Chat
                    </button>
                  </div>
                </div>
              </div>

              {/* Compact Audit Trail */}
              {selected.auditTrail.length > 0 && (
                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">Audit Timestamps</div>
                  <div className="lc-log-list">
                    {selected.auditTrail.map((a, idx) => (
                      <div key={idx} className="lc-log-entry">
                        {new Date(a.timestamp).toLocaleTimeString()} • {a.actorUsername} —{' '}
                        {a.detail}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Bottom Criteria Filter Bar (matching screenshot bottom panel) */}
      <div className="lc-criteria-panel">
        <div className="lc-criteria-heading">
          <span>Dispatch filter criteria</span>
          <span className="lc-mdt-muted">{searchMode.toUpperCase()} MATCH</span>
        </div>
        <div className="lc-criteria-grid">
          <label className="lc-field-group">
            <span className="lc-field-label">Call category</span>
            <input
              aria-label="Filter call category"
              className="lc-mdt-input"
              placeholder="e.g. Reckless Driving, Structure Smoke..."
              value={localCategoryQuery}
              onChange={(e) => setLocalCategoryQuery(e.target.value)}
            />
          </label>
          <label className="lc-field-group">
            <span className="lc-field-label">Caller / Reporter</span>
            <input
              aria-label="Filter caller username"
              className="lc-mdt-input"
              placeholder="Reporter username..."
              value={localReporterQuery}
              onChange={(e) => setLocalReporterQuery(e.target.value)}
            />
          </label>
        </div>
        <div className="lc-criteria-footer">
          <button
            type="button"
            className="lc-mdt-btn"
            onClick={() => {
              setLocalCategoryQuery('');
              setLocalReporterQuery('');
              onClearSearch();
            }}
          >
            CLEAR
          </button>
          <span className="lc-provenance-legend">
            CAD • COMPANION • ROLE-SCOPED • AUDIT PRESERVED
          </span>
          <button
            type="button"
            className="lc-mdt-btn lc-mdt-btn-green"
            onClick={async () => onUpdate(await api.getSnapshot())}
          >
            <MdtGlyph name="search" size={13} />
            SYNC QUEUE
          </button>
        </div>
      </div>
    </div>
  );
}
