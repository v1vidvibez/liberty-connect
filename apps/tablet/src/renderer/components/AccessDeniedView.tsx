import { useState } from 'react';
import type { ClientAssignableRole } from '@liberty-connect/protocol';
import { LcBadge, LcButton, LcCard, LcIcon } from '@liberty-connect/ui-kit';
import type { TabletBridgeApi, TabletSnapshotView } from '../types.js';

export function AccessDeniedView({
  api,
  snapshot,
  onUpdate,
}: {
  api: TabletBridgeApi;
  snapshot: TabletSnapshotView;
  onUpdate: (next: TabletSnapshotView) => void;
}) {
  const [username, setUsername] = useState(
    snapshot.username === 'UnpairedUser' ? '' : snapshot.username,
  );
  const [serverCode, setServerCode] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [role, setRole] = useState<ClientAssignableRole>('police');
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="lc-mdt-denied-box lc-mdt-stack">
      <div className="lc-mdt-banner-danger" role="alert" data-testid="tablet-access-denied">
        <div className="lc-mdt-row">
          <LcIcon name="shield" size={22} />
          <strong>Authorized Responders Only — Access Denied</strong>
        </div>
        <p>
          Current account <strong>{snapshot.username}</strong> has role{' '}
          <LcBadge tone="danger">{snapshot.role}</LcBadge>. Civilians do not have access to
          Police/Sheriff MDT, CAD incidents, or companion Records/BOLOs.
        </p>
      </div>

      <LcCard className="lc-mdt-stack">
        <strong>Join Responder Tablet</strong>
        <p className="lc-mdt-muted">
          Enter your Roblox username, the Server Code, and your Invite Code from your server owner.
        </p>
        {error && <div className="lc-mdt-banner-danger">{error}</div>}
        <input
          className="lc-mdt-input"
          placeholder="Roblox Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <input
          className="lc-mdt-input"
          placeholder="Server Code (e.g. LCRP-4A1F)"
          value={serverCode}
          onChange={(e) => setServerCode(e.target.value)}
        />
        <input
          className="lc-mdt-input"
          placeholder="Invite Code"
          value={inviteCode}
          onChange={(e) => setInviteCode(e.target.value)}
        />
        <select
          aria-label="Department Role"
          className="lc-mdt-select"
          value={role}
          onChange={(e) => setRole(e.target.value as ClientAssignableRole)}
        >
          <option value="police">Police / Sheriff</option>
          <option value="fire_ems">Fire / EMS</option>
          <option value="civilian">Civilian (Denied)</option>
        </select>
        <LcButton
          onClick={async () => {
            setError(null);
            try {
              onUpdate(
                await api.joinServer({
                  username,
                  serverCode,
                  inviteCode,
                  role,
                }),
              );
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not join server. Check your codes.');
            }
          }}
        >
          Join Server
        </LcButton>
      </LcCard>
    </div>
  );
}
