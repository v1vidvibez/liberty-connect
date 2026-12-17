import { useEffect, useState } from 'react';
import type { RecordKind } from '@liberty-connect/protocol';
import type { SearchMatchMode, WorklistItem } from '../App.js';
import type { TabletBridgeApi, TabletRecordView, TabletSnapshotView } from '../types.js';
import { MdtGlyph } from './DeptIcons.js';

const RECORD_KINDS: readonly RecordKind[] = [
  'person',
  'vehicle',
  'plate',
  'bolo',
  'warrant',
  'citation',
  'report',
  'note',
];

function matchesQuery(text: string, query: string, mode: SearchMatchMode): boolean {
  if (!query) return true;
  const hay = text.toLowerCase();
  return mode === 'exact' ? hay === query : hay.includes(query);
}

export function RecordsBoloView({
  api,
  snapshot,
  globalSearch,
  searchMode,
  onSearchModeChange,
  filterKind,
  onFilterKindChange,
  defaultCreateKind,
  draftFromTemplate,
  onClearDraft,
  onAddToWorklist,
  onUpdate,
}: {
  api: TabletBridgeApi;
  snapshot: TabletSnapshotView;
  globalSearch: string;
  searchMode: SearchMatchMode;
  onSearchModeChange: (mode: SearchMatchMode) => void;
  filterKind: 'all' | RecordKind;
  onFilterKindChange: (kind: 'all' | RecordKind) => void;
  defaultCreateKind: RecordKind;
  draftFromTemplate: { kind: RecordKind; title: string; subject: string; details: string } | null;
  onClearDraft: () => void;
  onAddToWorklist: (item: WorklistItem) => void;
  onUpdate: (next: TabletSnapshotView) => void;
}) {
  const [kind, setKind] = useState<RecordKind>(draftFromTemplate?.kind ?? defaultCreateKind);
  const [title, setTitle] = useState(draftFromTemplate?.title ?? '');
  const [subject, setSubject] = useState(draftFromTemplate?.subject ?? '');
  const [details, setDetails] = useState(draftFromTemplate?.details ?? '');

  const [showArchived, setShowArchived] = useState(false);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(
    snapshot.records[0]?.recordId ?? null,
  );
  const [editing, setEditing] = useState<TabletRecordView | null>(null);
  const [editDetails, setEditDetails] = useState('');
  const [editSummary, setEditSummary] = useState('');

  useEffect(() => {
    if (draftFromTemplate) {
      setKind(draftFromTemplate.kind);
      setTitle(draftFromTemplate.title);
      setSubject(draftFromTemplate.subject);
      setDetails(draftFromTemplate.details);
    }
  }, [draftFromTemplate]);

  useEffect(() => {
    if (!draftFromTemplate) {
      setKind(defaultCreateKind);
    }
  }, [defaultCreateKind, draftFromTemplate]);

  const q = globalSearch.trim().toLowerCase();
  const visible = snapshot.records.filter((r) => {
    if (!showArchived && r.archived) return false;
    if (filterKind !== 'all' && r.kind !== filterKind) return false;
    if (!q) return true;
    return (
      matchesQuery(r.title, q, searchMode) ||
      matchesQuery(r.subject, q, searchMode) ||
      matchesQuery(r.details, q, searchMode)
    );
  });

  const selected: TabletRecordView | null =
    visible.find((r) => r.recordId === selectedRecordId) ?? visible[0] ?? null;

  const isAlertKind = selected?.kind === 'bolo' || selected?.kind === 'warrant';

  return (
    <div className="lc-mdt-view">
      {/* Section Header with Amber Vertical Stripe & PARTIAL/EXACT Toggle */}
      <div className="lc-section-header">
        <div className="lc-section-title-group">
          <span className="lc-amber-stripe" aria-hidden="true" />
          <span className="lc-section-title">
            {filterKind === 'all' ? 'RECORDS & BOLO INQUIRY' : `${filterKind.toUpperCase()} INQUIRY`}
          </span>
          <span className="lc-section-subtitle">
            Role-scoped • permission controlled • edit history logged
          </span>
        </div>

        <div className="lc-mdt-row">
          <select
            aria-label="Filter record kind"
            className="lc-mdt-top-select"
            value={filterKind}
            onChange={(e) => onFilterKindChange(e.target.value as 'all' | RecordKind)}
          >
            <option value="all">All Categories</option>
            {RECORD_KINDS.map((k) => (
              <option key={k} value={k}>
                {k.toUpperCase()}
              </option>
            ))}
          </select>

          <label className="lc-mdt-row lc-mdt-muted">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Archived
          </label>

          <div className="lc-mode-toggle" role="group" aria-label="Records search matching mode">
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
      </div>

      {/* Permanent Local Companion Disclaimer Banner */}
      <div className="lc-mdt-banner-warn" role="note" data-testid="records-rp-banner">
        <span>
          Local companion roleplay records — not verified Roblox, government, DMV, criminal justice,
          or real-world data.
        </span>
      </div>

      {/* Master-Detail Split Workspace */}
      <div className="lc-master-detail">
        {/* Left Records Returns Panel */}
        <section className="lc-returns-panel" aria-label="Records returns">
          <div className="lc-panel-header">
            <span>RECORDS RETURNS</span>
            <span className="lc-panel-count">
              {visible.length} {visible.length === 1 ? 'result' : 'results'}
            </span>
          </div>
          <div className="lc-returns-list">
            {visible.length === 0 ? (
              <div className="lc-detail-panel">
                <span className="lc-mdt-muted">No matching RP records in this category.</span>
              </div>
            ) : (
              visible.map((rec) => {
                const isSelected = selected?.recordId === rec.recordId;
                return (
                  <button
                    key={rec.recordId}
                    type="button"
                    className={`lc-return-item ${isSelected ? 'lc-return-item-selected' : ''}`}
                    onClick={() => {
                      setSelectedRecordId(rec.recordId);
                      setEditing(null);
                    }}
                  >
                    <div className="lc-return-title">
                      <span>{rec.subject}</span>
                      <span>{rec.kind.toUpperCase()}</span>
                    </div>
                    <div className="lc-return-meta">
                      <span>{new Date(rec.createdAt).toLocaleDateString()}</span>
                      <span>{rec.archived ? 'ARCHIVED' : 'ACTIVE'}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Structured Record Detail Panel */}
        <section className="lc-detail-panel" aria-label="Record detail panel">
          {!selected ? (
            <div className="lc-mdt-muted">
              Select a record from the returns list or file a new entry below.
            </div>
          ) : (
            <>
              <div className="lc-detail-head">
                <div>
                  <div className="lc-detail-name">{selected.title}</div>
                  <div className="lc-detail-sub">
                    {selected.kind.toUpperCase()} — LOCAL COMPANION AUTHORIZED RETURN
                  </div>
                </div>
                <div className="lc-detail-actions-top">
                  <button
                    type="button"
                    className="lc-mdt-btn lc-mdt-btn-amber"
                    onClick={() =>
                      onAddToWorklist({
                        id: `rec-${selected.recordId}`,
                        kind: 'record',
                        title: selected.subject,
                        subtitle: `${selected.kind.toUpperCase()} • ${selected.archived ? 'Archived' : 'Active'}`,
                      })
                    }
                  >
                    <MdtGlyph name="worklist" size={13} />
                    Add to Worklist
                  </button>
                  <button
                    type="button"
                    className="lc-mdt-btn lc-mdt-btn-blue"
                    onClick={() => {
                      setEditing(selected);
                      setEditDetails(selected.details);
                      setEditSummary('');
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="lc-mdt-btn"
                    onClick={async () =>
                      onUpdate(
                        await api.archiveRecord({
                          recordId: selected.recordId,
                          archived: !selected.archived,
                        }),
                      )
                    }
                  >
                    {selected.archived ? 'Restore' : 'Archive'}
                  </button>
                  <button
                    type="button"
                    className="lc-mdt-btn lc-mdt-btn-danger"
                    onClick={async () => onUpdate(await api.deleteRecord(selected.recordId))}
                  >
                    Delete
                  </button>
                </div>
              </div>

              {isAlertKind && (
                <div className="lc-mdt-row">
                  <div className="lc-flag-danger-card">
                    <span className="lc-flag-danger-title">
                      Active {selected.kind.toUpperCase()} Alert
                    </span>
                    <span className="lc-flag-danger-sub">Roleplay Safety — Documented</span>
                  </div>
                </div>
              )}

              {/* 3-Column Structured Metadata Grid */}
              <div className="lc-meta-grid-3">
                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">Identity / Subject</div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Subject</span>
                    <span className="lc-meta-v">{selected.subject}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Category</span>
                    <span className="lc-meta-v">{selected.kind.toUpperCase()}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Status</span>
                    <span className="lc-meta-v">{selected.archived ? 'ARCHIVED' : 'ACTIVE'}</span>
                  </div>
                </div>

                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">Filing &amp; Provenance</div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Filed By</span>
                    <span className="lc-meta-v">{selected.createdByUsername}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Created</span>
                    <span className="lc-meta-v">
                      {new Date(selected.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Source</span>
                    <span className="lc-meta-v">LOCAL RP</span>
                  </div>
                </div>

                <div className="lc-meta-card">
                  <div className="lc-meta-card-title">Linked History</div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Revisions</span>
                    <span className="lc-meta-v">{selected.editHistory.length}</span>
                  </div>
                  <div className="lc-meta-kv">
                    <span className="lc-meta-k">Record ID</span>
                    <span className="lc-meta-v">{selected.recordId.slice(0, 8)}</span>
                  </div>
                </div>
              </div>

              {/* Record Details Body */}
              <div className="lc-meta-card">
                <div className="lc-meta-card-title">Case Narrative / Details</div>
                <div>{selected.details || 'No additional narrative recorded.'}</div>
              </div>

              {/* Immutable Edit History */}
              {selected.editHistory.length > 0 && (
                <div className="lc-meta-card" data-testid={`history-${selected.recordId}`}>
                  <div className="lc-meta-card-title">Immutable Edit History</div>
                  <div className="lc-log-list">
                    {selected.editHistory.map((h, i) => (
                      <div key={i} className="lc-log-entry">
                        {new Date(h.editedAt).toLocaleTimeString()} • {h.editedByUsername}:{' '}
                        {h.summary}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Inline Edit Drawer */}
              {editing && editing.recordId === selected.recordId && (
                <div className="lc-criteria-panel">
                  <div className="lc-criteria-heading">
                    <span>Edit Selected Record</span>
                    <span className="lc-mdt-muted">LOGGED IN IMMUTABLE HISTORY</span>
                  </div>
                  <textarea
                    aria-label="Updated record details"
                    className="lc-mdt-textarea"
                    value={editDetails}
                    onChange={(e) => setEditDetails(e.target.value)}
                  />
                  <input
                    aria-label="Edit summary"
                    className="lc-mdt-input"
                    placeholder="Reason for edit (logged in immutable history)..."
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                  />
                  <div className="lc-mdt-btn-row">
                    <button
                      type="button"
                      className="lc-mdt-btn lc-mdt-btn-green"
                      onClick={async () => {
                        const next = await api.updateRecord({
                          recordId: editing.recordId,
                          details: editDetails,
                          editSummary: editSummary || 'Updated details',
                        });
                        setEditing(null);
                        onUpdate(next);
                      }}
                    >
                      Commit Edit
                    </button>
                    <button
                      type="button"
                      className="lc-mdt-btn"
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Bottom Criteria & Record Entry Panel (matching screenshot bottom form bar) */}
      <div className="lc-criteria-panel">
        <div className="lc-criteria-heading">
          <span>Record &amp; BOLO entry criteria</span>
          <span className="lc-mdt-muted">LOCAL COMPANION FILING</span>
        </div>

        <div className="lc-criteria-grid">
          <label className="lc-field-group">
            <span className="lc-field-label">Record kind</span>
            <select
              aria-label="Record kind"
              className="lc-mdt-select"
              value={kind}
              onChange={(e) => setKind(e.target.value as RecordKind)}
            >
              {RECORD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="lc-field-group">
            <span className="lc-field-label">Record title</span>
            <input
              aria-label="Record title"
              className="lc-mdt-input"
              placeholder="Title (e.g. Wanted Black SUV)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="lc-field-group">
            <span className="lc-field-label">Subject / Plate / Username</span>
            <input
              aria-label="Record subject or plate"
              className="lc-mdt-input"
              placeholder="Subject / Plate / Username"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
        </div>

        <label className="lc-field-group">
          <span className="lc-field-label">Record details</span>
          <textarea
            aria-label="Record details"
            className="lc-mdt-textarea"
            placeholder="Incident narrative, plate identifiers, safety flags..."
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </label>

        <div className="lc-criteria-footer">
          <button
            type="button"
            className="lc-mdt-btn"
            onClick={() => {
              setTitle('');
              setSubject('');
              setDetails('');
              onClearDraft();
            }}
          >
            CLEAR
          </button>
          <span className="lc-provenance-legend">
            LOCAL RP • COMPANION ONLY • PROVENANCE PRESERVED
          </span>
          <button
            type="button"
            className="lc-mdt-btn lc-mdt-btn-green"
            onClick={async () => {
              if (!title.trim() || !subject.trim()) return;
              const prevIds = new Set(snapshot.records.map((r) => r.recordId));
              const next = await api.createRecord({ kind, title, subject, details });
              const created = next.records.find((r) => !prevIds.has(r.recordId));
              if (created) {
                setSelectedRecordId(created.recordId);
                if (filterKind !== 'all' && filterKind !== created.kind) {
                  onFilterKindChange('all');
                }
              }
              setTitle('');
              setSubject('');
              setDetails('');
              onClearDraft();
              onUpdate(next);
            }}
          >
            Save Record
          </button>
        </div>
      </div>
    </div>
  );
}
