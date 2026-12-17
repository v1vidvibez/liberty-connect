import { useState } from 'react';
import type { RecordKind } from '@liberty-connect/protocol';
import type { TabletBridgeApi, TabletSnapshotView } from '../types.js';

export type ToolsSectionFocus = 'all' | 'messages' | 'roster';

export function OfficerToolsView({
  api,
  snapshot,
  sectionFocus = 'all',
  onUseTemplate,
  onUpdate,
}: {
  api: TabletBridgeApi;
  snapshot: TabletSnapshotView;
  sectionFocus?: ToolsSectionFocus;
  onUseTemplate: (draft: {
    kind: RecordKind;
    title: string;
    subject: string;
    details: string;
  }) => void;
  onUpdate: (next: TabletSnapshotView) => void;
}) {
  const [shiftNote, setShiftNote] = useState('');
  const [dmTo, setDmTo] = useState('');
  const [dmBody, setDmBody] = useState('');
  const [cmdInput, setCmdInput] = useState(':h Unit responding to Plaza');
  const [cmdErr, setCmdErr] = useState<string | null>(null);

  const isPolice = snapshot.role === 'police';
  const hostLive = snapshot.hostStatus.status === 'live';

  const heading =
    sectionFocus === 'messages'
      ? 'UNIT MESSAGES & SHIFT NOTES'
      : sectionFocus === 'roster'
        ? 'ACTIVE UNIT STATUS ROSTER'
        : isPolice
          ? 'OFFICER UTILITIES & COMMANDS'
          : 'RESPONDER UTILITIES & ROSTER';

  return (
    <div className="lc-mdt-stack">
      {/* Section Header */}
      <div className="lc-section-header">
        <div className="lc-section-title-group">
          <span className="lc-amber-stripe" aria-hidden="true" />
          <span className="lc-section-title">{heading}</span>
          <span className="lc-section-subtitle">
            Companion shift tools • unit status • verified telemetry honesty
          </span>
        </div>
        <span className={`lc-status-code ${hostLive ? 'lc-status-code-ok' : 'lc-status-code-warn'}`}>
          {hostLive ? 'HOST LIVE' : 'HOST STANDBY'}
        </span>
      </div>

      {/* Roster & Quick DM Split */}
      <div className="lc-mdt-panel-grid">
        <section className="lc-detail-panel">
          <div className="lc-panel-header">
            <span>ACTIVE UNIT ROSTER</span>
            <span className="lc-panel-count">{snapshot.unitRoster.length} units</span>
          </div>
          <span className="lc-mdt-muted">
            Unit status badges are Companion-only unless live ER:LC feed is active.
          </span>
          <table className="lc-mdt-table">
            <thead>
              <tr>
                <th>Unit</th>
                <th>Agency</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.unitRoster.map((u) => (
                <tr key={u.uid}>
                  <td>{u.username}</td>
                  <td>{u.role}</td>
                  <td>
                    <span className="lc-status-code">{u.status} (Companion-only)</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="lc-detail-panel">
          <div className="lc-panel-header">
            <span>QUICK RESPONDER DM &amp; SHIFT NOTES</span>
          </div>

          <div className="lc-criteria-grid">
            <input
              aria-label="DM unit username"
              className="lc-mdt-input"
              placeholder="Target unit username..."
              value={dmTo}
              onChange={(e) => setDmTo(e.target.value)}
            />
            <input
              aria-label="DM message"
              className="lc-mdt-input"
              placeholder="Quick dispatch DM..."
              value={dmBody}
              onChange={(e) => setDmBody(e.target.value)}
            />
          </div>
          <div className="lc-mdt-btn-row">
            <button
              type="button"
              className="lc-mdt-btn lc-mdt-btn-blue"
              onClick={async () => {
                if (!dmTo.trim() || !dmBody.trim()) return;
                onUpdate(await api.sendQuickDm({ toUsername: dmTo, body: dmBody }));
                setDmBody('');
              }}
            >
              Send DM
            </button>
          </div>

          {snapshot.quickDms.length > 0 && (
            <div className="lc-log-list">
              {snapshot.quickDms.slice(0, 4).map((d) => (
                <div key={d.id} className="lc-log-entry">
                  {d.fromUsername} → {d.toUsername}: {d.body}
                </div>
              ))}
            </div>
          )}

          <div className="lc-mdt-row">
            <input
              aria-label="Shift note"
              className="lc-mdt-input"
              placeholder="Add shift dispatch note..."
              value={shiftNote}
              onChange={(e) => setShiftNote(e.target.value)}
            />
            <button
              type="button"
              className="lc-mdt-btn"
              onClick={async () => {
                if (!shiftNote.trim()) return;
                onUpdate(await api.addShiftNote(shiftNote));
                setShiftNote('');
              }}
            >
              Log Note
            </button>
          </div>

          {snapshot.shiftNotes.length > 0 && (
            <div className="lc-log-list">
              {snapshot.shiftNotes.slice(0, 4).map((n, i) => (
                <div key={i} className="lc-log-entry">
                  {n}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Reusable Report Templates */}
      <section className="lc-detail-panel">
        <div className="lc-panel-header">
          <span>REUSABLE REPORT TEMPLATES</span>
        </div>
        <div className="lc-mdt-btn-row">
          {snapshot.reportTemplates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="lc-mdt-btn"
              onClick={() => {
                if (isPolice) {
                  onUseTemplate({
                    kind: tpl.kind,
                    title: tpl.name,
                    subject: tpl.subjectHint,
                    details: tpl.bodyTemplate,
                  });
                } else {
                  void api.addShiftNote(`${tpl.name}: ${tpl.bodyTemplate}`).then(onUpdate);
                }
              }}
            >
              {tpl.name}
            </button>
          ))}
        </div>
      </section>

      {/* Police-Only Controlled Virtual Server Commands */}
      {isPolice && (
        <section className="lc-detail-panel" data-testid="tablet-commands-panel">
          <div className="lc-panel-header">
            <span>CONTROLLED VIRTUAL SERVER COMMANDS (3-STATE HONESTY)</span>
          </div>

          {!hostLive && (
            <div className="lc-mdt-banner-warn" data-testid="commands-standby-notice">
              <span>
                Host Bridge in Standby — <code>LibertyConnect-Host.exe</code> must be open to relay
                official ER:LC commands.
              </span>
            </div>
          )}

          {cmdErr && <div className="lc-mdt-banner-danger">{cmdErr}</div>}

          <div className="lc-mdt-row">
            <input
              aria-label="Single-line ER:LC command"
              className="lc-mdt-input"
              disabled={!hostLive}
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
            />
            <button
              type="button"
              className="lc-mdt-btn lc-mdt-btn-green"
              disabled={!hostLive}
              onClick={async () => {
                setCmdErr(null);
                try {
                  onUpdate(await api.submitCommand(cmdInput));
                } catch (err) {
                  setCmdErr(err instanceof Error ? err.message : 'Command rejected.');
                }
              }}
            >
              Send Command
            </button>
          </div>

          <table className="lc-mdt-table">
            <thead>
              <tr>
                <th>Command</th>
                <th>API Accepted</th>
                <th>Observed in Command Log</th>
                <th>In-Game Effect</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.commandReceipts.map((r) => (
                <tr key={r.receiptId}>
                  <td>{r.command}</td>
                  <td>{r.apiAccepted ? 'Yes' : 'No'}</td>
                  <td>{r.observedInCommandLog ? 'Observed' : 'Pending'}</td>
                  <td>
                    {r.inGameVisibleEffectVerified ? (
                      'Confirmed'
                    ) : (
                      <button
                        type="button"
                        className="lc-mdt-btn"
                        onClick={async () =>
                          onUpdate(await api.confirmCommandEffect(r.receiptId))
                        }
                      >
                        Unverified (Confirm Manually)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
