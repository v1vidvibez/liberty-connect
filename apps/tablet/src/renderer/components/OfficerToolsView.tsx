import { useState } from 'react';
import type { RecordKind } from '@liberty-connect/protocol';
import { LcBadge, LcButton, LcCard } from '@liberty-connect/ui-kit';
import type { TabletBridgeApi, TabletSnapshotView } from '../types.js';

export function OfficerToolsView({
  api,
  snapshot,
  onUseTemplate,
  onUpdate,
}: {
  api: TabletBridgeApi;
  snapshot: TabletSnapshotView;
  onUseTemplate: (draft: { kind: RecordKind; title: string; subject: string; details: string }) => void;
  onUpdate: (next: TabletSnapshotView) => void;
}) {
  const [shiftNote, setShiftNote] = useState('');
  const [dmTo, setDmTo] = useState('');
  const [dmBody, setDmBody] = useState('');
  const [cmdInput, setCmdInput] = useState(':h Unit responding to Plaza');
  const [cmdErr, setCmdErr] = useState<string | null>(null);

  const isPolice = snapshot.role === 'police';
  const hostLive = snapshot.hostStatus.status === 'live';

  return (
    <div className="lc-mdt-stack">
      <div className="lc-mdt-panel-grid">
        <LcCard className="lc-mdt-stack">
          <strong>Active Unit Roster</strong>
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
                    <LcBadge>{u.status} (Companion-only)</LcBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </LcCard>

        <LcCard className="lc-mdt-stack">
          <strong>Quick Responder DM &amp; Shift Notes</strong>
          <div className="lc-mdt-row">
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
            <LcButton
              variant="secondary"
              onClick={async () => {
                if (!dmTo.trim() || !dmBody.trim()) return;
                onUpdate(await api.sendQuickDm({ toUsername: dmTo, body: dmBody }));
                setDmBody('');
              }}
            >
              Send DM
            </LcButton>
          </div>
          {snapshot.quickDms.slice(0, 4).map((d) => (
            <div key={d.id} className="lc-mdt-muted">
              {d.fromUsername} → {d.toUsername}: {d.body}
            </div>
          ))}
          <div className="lc-mdt-row">
            <input
              aria-label="Shift note"
              className="lc-mdt-input"
              placeholder="Add shift dispatch note..."
              value={shiftNote}
              onChange={(e) => setShiftNote(e.target.value)}
            />
            <LcButton
              variant="secondary"
              onClick={async () => {
                if (!shiftNote.trim()) return;
                onUpdate(await api.addShiftNote(shiftNote));
                setShiftNote('');
              }}
            >
              Log Note
            </LcButton>
          </div>
          {snapshot.shiftNotes.slice(0, 4).map((n, i) => (
            <div key={i} className="lc-mdt-muted">
              {n}
            </div>
          ))}
        </LcCard>
      </div>

      <LcCard className="lc-mdt-stack">
        <strong>Reusable Report Templates</strong>
        <div className="lc-mdt-row">
          {snapshot.reportTemplates.map((tpl) => (
            <LcButton
              key={tpl.id}
              variant="secondary"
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
            </LcButton>
          ))}
        </div>
      </LcCard>

      {isPolice && (
        <LcCard className="lc-mdt-stack" data-testid="tablet-commands-panel">
          <strong>Controlled Virtual Server Commands (3-State Honesty)</strong>
          {!hostLive && (
            <div className="lc-mdt-banner-warn" data-testid="commands-standby-notice">
              Host Bridge in Standby — <code>LibertyConnect-Host.exe</code> must be open to relay
              official ER:LC commands.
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
            <LcButton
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
            </LcButton>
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
                      <LcButton
                        variant="secondary"
                        onClick={async () => onUpdate(await api.confirmCommandEffect(r.receiptId))}
                      >
                        Unverified (Confirm Manually)
                      </LcButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </LcCard>
      )}
    </div>
  );
}
