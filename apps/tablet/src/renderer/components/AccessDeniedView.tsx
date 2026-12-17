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
  const [uid, setUid] = useState(snapshot.uid);
  const [username, setUsername] = useState(snapshot.username);
  const [role, setRole] = useState<ClientAssignableRole>('police');
  const [pairingToken, setPairingToken] = useState('');
  const [dbUrl, setDbUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [authDomain, setAuthDomain] = useState('');
  const [projectId, setProjectId] = useState('');
  const [appId, setAppId] = useState('');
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
          <LcBadge tone="danger">{snapshot.role}</LcBadge>. Civilians are strictly denied access to
          Police/Sheriff MDT, CAD incidents, and companion Records/BOLOs by Host/Firebase security
          rules.
        </p>
      </div>

      <LcCard className="lc-mdt-stack">
        <strong>Pair Responder Tablet</strong>
        <LcBadge>
          Secret Vault:{' '}
          {snapshot.vaultStatus.persistenceMode === 'dpapi' ? 'DPAPI safeStorage' : 'Memory-Only'}
        </LcBadge>
        {error && <div className="lc-mdt-banner-danger">{error}</div>}
        <input className="lc-mdt-input" placeholder="UID" value={uid} onChange={(e) => setUid(e.target.value)} />
        <input className="lc-mdt-input" placeholder="Exact Roblox Username" value={username} onChange={(e) => setUsername(e.target.value)} />
        <select
          aria-label="Assigned Role"
          className="lc-mdt-select"
          value={role}
          onChange={(e) => setRole(e.target.value as ClientAssignableRole)}
        >
          <option value="police">Police / Sheriff</option>
          <option value="fire_ems">Fire / EMS</option>
          <option value="civilian">Civilian (Denied)</option>
        </select>
        <input className="lc-mdt-input" type="password" placeholder="Pairing Token" value={pairingToken} onChange={(e) => setPairingToken(e.target.value)} />
        <input className="lc-mdt-input" placeholder="Firebase RTDB URL" value={dbUrl} onChange={(e) => setDbUrl(e.target.value)} />
        <input className="lc-mdt-input" placeholder="Firebase Web API Key" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
        <input className="lc-mdt-input" placeholder="Auth Domain" value={authDomain} onChange={(e) => setAuthDomain(e.target.value)} />
        <input className="lc-mdt-input" placeholder="Project ID" value={projectId} onChange={(e) => setProjectId(e.target.value)} />
        <input className="lc-mdt-input" placeholder="App ID" value={appId} onChange={(e) => setAppId(e.target.value)} />
        <LcButton
          onClick={async () => {
            setError(null);
            try {
              onUpdate(
                await api.savePairing({
                  uid,
                  username,
                  role,
                  pairingToken,
                  firebaseConfig: {
                    apiKey,
                    authDomain,
                    databaseURL: dbUrl,
                    projectId,
                    appId,
                  },
                }),
              );
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Invalid pairing credentials.');
            }
          }}
        >
          Save Responder Pairing
        </LcButton>
      </LcCard>
    </div>
  );
}
