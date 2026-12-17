import { useState } from 'react';
import type { RecordKind } from '@liberty-connect/protocol';
import { LcBadge, LcButton, LcCard, LcEmptyState } from '@liberty-connect/ui-kit';
import type { TabletBridgeApi, TabletRecordView, TabletSnapshotView } from '../types.js';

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

export function RecordsBoloView({
  api,
  snapshot,
  globalSearch,
  draftFromTemplate,
  onClearDraft,
  onUpdate,
}: {
  api: TabletBridgeApi;
  snapshot: TabletSnapshotView;
  globalSearch: string;
  draftFromTemplate: { kind: RecordKind; title: string; subject: string; details: string } | null;
  onClearDraft: () => void;
  onUpdate: (next: TabletSnapshotView) => void;
}) {
  const [kind, setKind] = useState<RecordKind>(draftFromTemplate?.kind ?? 'bolo');
  const [title, setTitle] = useState(draftFromTemplate?.title ?? '');
  const [subject, setSubject] = useState(draftFromTemplate?.subject ?? '');
  const [details, setDetails] = useState(draftFromTemplate?.details ?? '');

  const [filterKind, setFilterKind] = useState<'all' | RecordKind>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<TabletRecordView | null>(null);
  const [editDetails, setEditDetails] = useState('');
  const [editSummary, setEditSummary] = useState('');

  const q = globalSearch.trim().toLowerCase();
  const visible = snapshot.records.filter((r) => {
    if (!showArchived && r.archived) return false;
    if (filterKind !== 'all' && r.kind !== filterKind) return false;
    if (!q) return true;
    return (
      r.title.toLowerCase().includes(q) ||
      r.subject.toLowerCase().includes(q) ||
      r.details.toLowerCase().includes(q)
    );
  });

  return (
    <div className="lc-mdt-stack">
      <div className="lc-mdt-banner-warn" role="note" data-testid="records-rp-banner">
        Local companion roleplay records — not verified Roblox, government, DMV, criminal justice,
        or real-world data.
      </div>

      <LcCard className="lc-mdt-stack">
        <strong>Create Record / BOLO</strong>
        <div className="lc-mdt-panel-grid">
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
          <input
            aria-label="Record title"
            className="lc-mdt-input"
            placeholder="Title (e.g. Stolen Red Sedan BOLO)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            aria-label="Record subject or plate"
            className="lc-mdt-input"
            placeholder="Subject / Plate / Username"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>
        <textarea
          aria-label="Record details"
          className="lc-mdt-textarea"
          placeholder="Details..."
          value={details}
          onChange={(e) => setDetails(e.target.value)}
        />
        <div className="lc-mdt-row">
          <LcButton
            onClick={async () => {
              if (!title.trim() || !subject.trim()) return;
              const next = await api.createRecord({ kind, title, subject, details });
              setTitle('');
              setSubject('');
              setDetails('');
              onClearDraft();
              onUpdate(next);
            }}
          >
            Save Record
          </LcButton>
        </div>
      </LcCard>

      <LcCard className="lc-mdt-row">
        <strong>Filter:</strong>
        <select
          aria-label="Filter record kind"
          className="lc-mdt-select"
          value={filterKind}
          onChange={(e) => setFilterKind(e.target.value as 'all' | RecordKind)}
        >
          <option value="all">All Categories</option>
          {RECORD_KINDS.map((k) => (
            <option key={k} value={k}>
              {k.toUpperCase()}
            </option>
          ))}
        </select>
        <label className="lc-mdt-row">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          Show Archived
        </label>
      </LcCard>

      {visible.length === 0 ? (
        <LcEmptyState title="No matching RP records" />
      ) : (
        visible.map((rec) => (
          <LcCard key={rec.recordId} className="lc-mdt-stack">
            <div className="lc-mdt-row">
              <strong>{rec.title}</strong>
              <LcBadge>{rec.kind.toUpperCase()}</LcBadge>
              <LcBadge tone={rec.archived ? 'warn' : 'ok'}>
                {rec.archived ? 'Archived' : 'Active'}
              </LcBadge>
              <span className="lc-mdt-muted">
                Subject: {rec.subject} • By {rec.createdByUsername} (
                {new Date(rec.createdAt).toLocaleTimeString()})
              </span>
            </div>
            <p>{rec.details}</p>

            {rec.editHistory.length > 0 && (
              <div className="lc-mdt-stack" data-testid={`history-${rec.recordId}`}>
                <strong className="lc-mdt-muted">Edit History:</strong>
                {rec.editHistory.map((h, i) => (
                  <div key={i} className="lc-mdt-muted">
                    {new Date(h.editedAt).toLocaleTimeString()} • {h.editedByUsername}: {h.summary}
                  </div>
                ))}
              </div>
            )}

            <div className="lc-mdt-row">
              <LcButton
                variant="secondary"
                onClick={() => {
                  setEditing(rec);
                  setEditDetails(rec.details);
                  setEditSummary('');
                }}
              >
                Edit
              </LcButton>
              <LcButton
                variant="secondary"
                onClick={async () =>
                  onUpdate(
                    await api.archiveRecord({ recordId: rec.recordId, archived: !rec.archived }),
                  )
                }
              >
                {rec.archived ? 'Restore' : 'Archive'}
              </LcButton>
              <LcButton
                variant="danger"
                onClick={async () => onUpdate(await api.deleteRecord(rec.recordId))}
              >
                Delete
              </LcButton>
            </div>
          </LcCard>
        ))
      )}

      {editing && (
        <LcCard className="lc-mdt-stack">
          <strong>Edit Record: {editing.title}</strong>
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
          <div className="lc-mdt-row">
            <LcButton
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
            </LcButton>
            <LcButton variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </LcButton>
          </div>
        </LcCard>
      )}
    </div>
  );
}
