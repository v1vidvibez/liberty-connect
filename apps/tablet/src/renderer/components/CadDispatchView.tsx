import { useState } from 'react';
import { LcBadge, LcButton, LcCard, LcEmptyState } from '@liberty-connect/ui-kit';
import type { CadIncidentView, TabletBridgeApi, TabletSnapshotView } from '../types.js';

export function CadDispatchView({
  api,
  snapshot,
  globalSearch,
  onUpdate,
}: {
  api: TabletBridgeApi;
  snapshot: TabletSnapshotView;
  globalSearch: string;
  onUpdate: (next: TabletSnapshotView) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(
    snapshot.incidents[0]?.incidentId ?? null,
  );
  const [noteText, setNoteText] = useState('');
  const [chatText, setChatText] = useState('');

  const q = globalSearch.trim().toLowerCase();
  const filtered = snapshot.incidents.filter(
    (inc) =>
      !q ||
      inc.category.toLowerCase().includes(q) ||
      inc.description.toLowerCase().includes(q) ||
      inc.reporterUsername.toLowerCase().includes(q),
  );

  const activeCalls = filtered.filter((i) => i.status !== 'resolved' && i.status !== 'closed');
  const clearedCalls = filtered.filter((i) => i.status === 'resolved' || i.status === 'closed');
  const highPriority = activeCalls.filter((i) => i.priority !== 'routine' || i.assistanceRequested);
  const pendingAck = activeCalls.filter((i) => i.status === 'open');

  const selected: CadIncidentView | null =
    filtered.find((i) => i.incidentId === selectedId) ?? filtered[0] ?? null;

  return (
    <div className="lc-mdt-stack">
      <div className="lc-mdt-stats" aria-label="Dispatch summary">
        <div className="lc-mdt-stat-tile">
          <div className="lc-mdt-muted">Active Calls</div>
          <strong>{activeCalls.length}</strong>
        </div>
        <div className="lc-mdt-stat-tile">
          <div className="lc-mdt-muted">High Priority / Assist</div>
          <strong>{highPriority.length}</strong>
        </div>
        <div className="lc-mdt-stat-tile">
          <div className="lc-mdt-muted">Pending Ack</div>
          <strong>{pendingAck.length}</strong>
        </div>
        <div className="lc-mdt-stat-tile">
          <div className="lc-mdt-muted">Recent Cleared</div>
          <strong>{clearedCalls.length}</strong>
        </div>
      </div>

      <div className="lc-mdt-panel-grid">
        <LcCard className="lc-mdt-stack">
          <strong>Dispatch Queue</strong>
          {filtered.length === 0 ? (
            <LcEmptyState
              title="No active CAD calls"
              subtitle="Eligible 911 / CAD calls appear here in real time."
            />
          ) : (
            filtered.map((inc) => (
              <LcCard key={inc.incidentId} className="lc-mdt-stack">
                <div className="lc-mdt-row">
                  <strong>{inc.category}</strong>
                  <LcBadge tone={inc.priority === 'critical' ? 'danger' : 'warn'}>
                    {inc.priority}
                  </LcBadge>
                  <LcBadge tone={inc.status === 'resolved' || inc.status === 'closed' ? 'ok' : 'neutral'}>
                    {inc.status}
                  </LcBadge>
                  {inc.assistanceRequested && <LcBadge tone="danger">ASSISTANCE</LcBadge>}
                </div>
                <p className="lc-mdt-muted">{inc.description}</p>
                <div className="lc-mdt-row">
                  <span className="lc-mdt-muted">
                    Assigned: {inc.assignedUnitName ?? 'Unassigned'}
                  </span>
                  <LcButton
                    variant="secondary"
                    data-testid={`select-inc-${inc.incidentId}`}
                    onClick={() => setSelectedId(inc.incidentId)}
                  >
                    Open Call
                  </LcButton>
                </div>
              </LcCard>
            ))
          )}
        </LcCard>

        {selected && (
          <LcCard className="lc-mdt-stack" data-testid="cad-detail-panel">
            <div className="lc-mdt-row">
              <strong>CAD Detail: {selected.category}</strong>
              <LcBadge data-testid="cad-selected-status">{selected.status}</LcBadge>
              {selected.assignedUnitName && <LcBadge tone="ok">{selected.assignedUnitName}</LcBadge>}
            </div>
            <p>{selected.description}</p>

            <div className="lc-mdt-row">
              <LcButton
                variant="secondary"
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
              </LcButton>
              <LcButton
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
              </LcButton>
              <LcButton
                variant="secondary"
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
              </LcButton>
              <LcButton
                variant="secondary"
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
              </LcButton>
              <LcButton
                variant="danger"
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
              </LcButton>
              <LcButton
                variant="secondary"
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
              </LcButton>
              <LcButton
                variant="secondary"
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
              </LcButton>
              <LcButton
                variant="secondary"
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
              </LcButton>
            </div>

            <div className="lc-mdt-stack">
              <strong>Private RP Notes ({selected.privateNotes.length})</strong>
              {selected.privateNotes.map((n) => (
                <div key={n.id} className="lc-mdt-muted">
                  [{new Date(n.createdAt).toLocaleTimeString()}] {n.authorUsername}: {n.body}
                </div>
              ))}
              <div className="lc-mdt-row">
                <input
                  aria-label="Private RP note"
                  className="lc-mdt-input"
                  placeholder="Attach private responder RP note..."
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                />
                <LcButton
                  variant="secondary"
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
                </LcButton>
              </div>
            </div>

            <div className="lc-mdt-stack">
              <strong>Incident Chat ({selected.messages.length})</strong>
              {selected.messages.map((m) => (
                <div key={m.msgId} className="lc-mdt-muted">
                  <strong>{m.senderUsername}:</strong> {m.body}
                </div>
              ))}
              <div className="lc-mdt-row">
                <input
                  aria-label="Incident chat message"
                  className="lc-mdt-input"
                  placeholder="Message caller / responders..."
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                />
                <LcButton
                  variant="secondary"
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
                </LcButton>
              </div>
            </div>

            <div className="lc-mdt-stack">
              <strong>Audit Timestamps</strong>
              {selected.auditTrail.map((a, idx) => (
                <div key={idx} className="lc-mdt-muted">
                  {new Date(a.timestamp).toLocaleTimeString()} • {a.actorUsername} — {a.detail}
                </div>
              ))}
            </div>
          </LcCard>
        )}
      </div>
    </div>
  );
}
