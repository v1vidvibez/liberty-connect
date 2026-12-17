import { useState } from 'react';
import { LcIcon } from '@liberty-connect/ui-kit';
import type { TabletBridgeApi, TabletSnapshotView } from '../types.js';
import { DeptIcon } from './DeptIcons.js';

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
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isDeniedCivilian = snapshot.signedIn && snapshot.accessDenied;

  return (
    <div className="lc-mdt-denied-box" data-testid="tablet-signin-screen">
      {isDeniedCivilian && (
        <div className="lc-mdt-banner-danger" role="alert" data-testid="tablet-access-denied">
          <div className="lc-mdt-row">
            <LcIcon name="shield" size={20} />
            <strong>Authorized Responders Only — Access Denied</strong>
          </div>
          <p>
            Signed-in account <strong>{snapshot.username}</strong> has role{' '}
            <span className="lc-status-code lc-status-code-danger">{snapshot.role}</span>. Civilians
            do not have access to Police/Sheriff MDT, Fire/EMS CAD, or companion Records/BOLOs.
          </p>
          <div className="lc-mdt-btn-row">
            <button
              type="button"
              className="lc-mdt-btn"
              onClick={async () => onUpdate(await api.signOut())}
            >
              Sign Out
            </button>
          </div>
        </div>
      )}

      <div className="lc-mdt-card lc-mdt-signin-card">
        <div className="lc-mdt-signin-head">
          <div className="lc-mdt-signin-badges" aria-hidden="true">
            <DeptIcon agency="pd" size={28} />
            <DeptIcon agency="sheriff" size={28} />
            <DeptIcon agency="fire" size={28} />
            <DeptIcon agency="ems" size={28} />
          </div>
          <div className="lc-section-title-group">
            <span className="lc-amber-stripe" aria-hidden="true" />
            <span className="lc-section-title">MDT RESPONDER SIGN-IN</span>
          </div>
          <span className="lc-mdt-muted">
            Enter your Roblox Username, Server Code, and Responder Invite Code. Your department
            (Police, Sheriff, Fire, or EMS) is detected automatically from your server account.
          </span>
        </div>

        {error && <div className="lc-mdt-banner-danger">{error}</div>}

        <label className="lc-field-group">
          <span className="lc-field-label">Roblox Username</span>
          <input
            aria-label="Roblox Username"
            className="lc-mdt-input"
            placeholder="e.g. OfficerJordan, DeputySam, Engine4..."
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>

        <div className="lc-criteria-grid">
          <label className="lc-field-group">
            <span className="lc-field-label">Server Code</span>
            <input
              aria-label="Server Code"
              className="lc-mdt-input"
              placeholder="e.g. LCRP-4A1F"
              value={serverCode}
              onChange={(e) => setServerCode(e.target.value)}
            />
          </label>
          <label className="lc-field-group">
            <span className="lc-field-label">Invite Code</span>
            <input
              aria-label="Invite Code"
              className="lc-mdt-input"
              placeholder="Responder invite code"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
            />
          </label>
        </div>

        <div className="lc-criteria-footer">
          <span className="lc-provenance-legend">
            AUTO-DEPARTMENT DETECTION • FAIL-CLOSED RBAC
          </span>
          <button
            type="button"
            className="lc-mdt-btn lc-mdt-btn-green"
            disabled={submitting}
            onClick={async () => {
              setError(null);
              if (!username.trim() || !serverCode.trim() || !inviteCode.trim()) {
                setError('Please enter your Roblox Username, Server Code, and Invite Code.');
                return;
              }
              setSubmitting(true);
              try {
                onUpdate(
                  await api.joinServer({
                    username,
                    serverCode,
                    inviteCode,
                  }),
                );
              } catch (err) {
                setError(
                  err instanceof Error ? err.message : 'Could not sign in. Check your codes.',
                );
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Sign In to MDT
          </button>
        </div>
      </div>
    </div>
  );
}
