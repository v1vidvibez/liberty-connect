import { useState } from 'react';
import type { HostSnapshotView, LibertyConnectHostApi } from '../types.js';

interface SetupWizardProps {
  api: LibertyConnectHostApi;
  snapshot: HostSnapshotView;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}

export function SetupWizard({ api, snapshot, onRefresh, onClose }: SetupWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fbConfig, setFbConfig] = useState({
    apiKey: snapshot.firebaseConfig?.apiKey ?? '',
    authDomain: snapshot.firebaseConfig?.authDomain ?? '',
    databaseURL: snapshot.firebaseConfig?.databaseURL ?? '',
    projectId: snapshot.firebaseConfig?.projectId ?? '',
    appId: snapshot.firebaseConfig?.appId ?? '',
  });
  const [authMode, setAuthMode] = useState<'anonymous' | 'email_password'>('email_password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [serverKey, setServerKey] = useState('');
  const [testCmd, setTestCmd] = useState(':h Liberty Connect Trusted IP verification');
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteDeviceType, setInviteDeviceType] = useState<'phone' | 'tablet' | 'any'>('any');
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleFirebaseConnect() {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.connectFirebase({
        config: fbConfig,
        authSecret:
          authMode === 'email_password'
            ? { mode: 'email_password', email, password }
            : { mode: 'anonymous' },
      });
      await onRefresh();
      setStatusMsg(`Connected to Firebase RTDB (Host UID: ${res.uid}).`);
      setStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAndTestKey() {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.setServerKey(serverKey);
      const info = await api.testErlcConnection();
      setServerKey('');
      await onRefresh();
      setStatusMsg(
        `ER:LC v2 verified: ${info.serverName} (${info.currentPlayers}/${info.maxPlayers} players).`,
      );
      setStep(3);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSkipStandalone() {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.skipToStandalone();
      await onRefresh();
      setStatusMsg(
        'Standalone / Firebase-Only Companion Mode enabled. You can add an ER:LC Server-Key later.',
      );
      setStep(4);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleTestTrustedIp() {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const receipt = await api.executeCommand(testCmd);
      await onRefresh();
      setStatusMsg(
        `API Accepted (${receipt.receiptId}). Check in-game server chat/log to confirm visible effect.`,
      );
      setStep(4);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateFirstInvite() {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const issued = await api.createInvite({
        username: inviteUsername,
        deviceType: inviteDeviceType,
        ttlMinutes: 15,
      });
      setIssuedCode(issued.code);
      await onRefresh();
      setStatusMsg(`Invite generated for ${issued.username} (valid 15 minutes, single-use).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleFinish() {
    await api.completeWizard();
    await onRefresh();
    onClose();
  }

  return (
    <section className="lc-card" aria-label="First-Run Host Setup Wizard">
      <div className="lc-row">
        <h2>Host First-Run Setup Wizard</h2>
        <span className="lc-badge">
          Vault:{' '}
          {snapshot.vaultStatus.encryptionAvailable
            ? 'Windows DPAPI (safeStorage)'
            : 'Session-only (OS encryption unavailable)'}
        </span>
      </div>

      <div className="lc-wizard-steps" role="tablist" aria-label="Setup steps">
        <div className={`lc-wizard-step ${step === 1 ? 'active' : ''}`}>1. Firebase Spark RTDB</div>
        <div className={`lc-wizard-step ${step === 2 ? 'active' : ''}`}>2. ER:LC Server-Key</div>
        <div className={`lc-wizard-step ${step === 3 ? 'active' : ''}`}>3. Trusted IP (4000)</div>
        <div className={`lc-wizard-step ${step === 4 ? 'active' : ''}`}>4. First Pairing Invite</div>
      </div>

      {errorMsg && (
        <div className="lc-alert lc-alert-error" role="alert">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="lc-alert lc-alert-ok" role="status">
          {statusMsg}
        </div>
      )}

      {step === 1 && (
        <div>
          <p className="lc-subtitle">
            Connect your free Firebase Spark project (Realtime Database + Auth). Phone and Tablet
            operate directly against Firebase even when this Host PC is closed.
          </p>
          <div className="lc-grid">
            <div className="lc-field">
              <label htmlFor="fb-api-key">Firebase Web API Key</label>
              <input
                id="fb-api-key"
                className="lc-input"
                value={fbConfig.apiKey}
                onChange={(e) => setFbConfig({ ...fbConfig, apiKey: e.target.value })}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="fb-db-url">Realtime Database URL (https://...)</label>
              <input
                id="fb-db-url"
                className="lc-input"
                value={fbConfig.databaseURL}
                onChange={(e) => setFbConfig({ ...fbConfig, databaseURL: e.target.value })}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="fb-auth-domain">Auth Domain</label>
              <input
                id="fb-auth-domain"
                className="lc-input"
                value={fbConfig.authDomain}
                onChange={(e) => setFbConfig({ ...fbConfig, authDomain: e.target.value })}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="fb-project-id">Project ID</label>
              <input
                id="fb-project-id"
                className="lc-input"
                value={fbConfig.projectId}
                onChange={(e) => setFbConfig({ ...fbConfig, projectId: e.target.value })}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="fb-app-id">App ID</label>
              <input
                id="fb-app-id"
                className="lc-input"
                value={fbConfig.appId}
                onChange={(e) => setFbConfig({ ...fbConfig, appId: e.target.value })}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="fb-auth-mode">Host Auth Mode</label>
              <select
                id="fb-auth-mode"
                className="lc-select"
                value={authMode}
                onChange={(e) =>
                  setAuthMode(e.target.value as 'anonymous' | 'email_password')
                }
              >
                <option value="email_password">Email &amp; Password (Recommended)</option>
                <option value="anonymous">Anonymous Auth</option>
              </select>
            </div>
            {authMode === 'email_password' && (
              <>
                <div className="lc-field">
                  <label htmlFor="fb-email">Host Owner Email</label>
                  <input
                    id="fb-email"
                    className="lc-input"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="lc-field">
                  <label htmlFor="fb-password">Host Owner Password</label>
                  <input
                    id="fb-password"
                    className="lc-input"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>
          <div className="lc-row">
            <button
              type="button"
              className="lc-btn"
              disabled={busy}
              onClick={() => void handleFirebaseConnect()}
            >
              Verify &amp; Connect Firebase
            </button>
            <button
              type="button"
              className="lc-btn lc-btn-secondary"
              onClick={() => setStep(2)}
            >
              Skip Step
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div>
          <p className="lc-subtitle">
            Find your key in-game under <strong>Server Settings -&gt; ER:LC API</strong>. The key
            never leaves this Host PC and is encrypted with Windows DPAPI (<code>safeStorage</code>).
          </p>
          <div className="lc-field">
            <label htmlFor="erlc-server-key">ER:LC Server-Key (Optional)</label>
            <input
              id="erlc-server-key"
              className="lc-input"
              type="password"
              placeholder="Paste ER:LC Server-Key (never shown again after save)"
              value={serverKey}
              onChange={(e) => setServerKey(e.target.value)}
            />
          </div>
          <div className="lc-row">
            <button
              type="button"
              className="lc-btn"
              disabled={busy || !serverKey.trim()}
              onClick={() => void handleSaveAndTestKey()}
            >
              Save Key &amp; Test GET /v2/server
            </button>
            <button
              type="button"
              className="lc-btn lc-btn-secondary"
              disabled={busy}
              onClick={() => void handleSkipStandalone()}
            >
              Skip to Standalone Companion Mode
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div>
          <p className="lc-subtitle">
            Optional Remote Command Check: ER:LC returns <strong>Error 4000</strong> if Remote
            Server Management / Trusted IP is not enabled for this PC in your ER:LC Server
            Settings. Commands are never auto-retried on failure.
          </p>
          <div className="lc-field">
            <label htmlFor="trusted-ip-cmd">Single-Line Verification Command</label>
            <input
              id="trusted-ip-cmd"
              className="lc-input"
              value={testCmd}
              onChange={(e) => setTestCmd(e.target.value)}
            />
          </div>
          <div className="lc-row">
            <button
              type="button"
              className="lc-btn"
              disabled={busy}
              onClick={() => void handleTestTrustedIp()}
            >
              Send Verification Command
            </button>
            <button
              type="button"
              className="lc-btn lc-btn-secondary"
              onClick={() => setStep(4)}
            >
              Continue Without Testing Commands
            </button>
          </div>
        </div>
      )}

      {step === 4 && (
        <div>
          <p className="lc-subtitle">
            Generate a single-use expiring invite code bound to an exact in-game Roblox username.
          </p>
          <div className="lc-grid">
            <div className="lc-field">
              <label htmlFor="wiz-username">Exact Roblox Username</label>
              <input
                id="wiz-username"
                className="lc-input"
                value={inviteUsername}
                onChange={(e) => setInviteUsername(e.target.value)}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="wiz-device">Device Type</label>
              <select
                id="wiz-device"
                className="lc-select"
                value={inviteDeviceType}
                onChange={(e) =>
                  setInviteDeviceType(e.target.value as 'phone' | 'tablet' | 'any')
                }
              >
                <option value="any">Phone or Tablet</option>
                <option value="phone">Phone Only</option>
                <option value="tablet">Tablet Only</option>
              </select>
            </div>
          </div>
          {issuedCode && (
            <div className="lc-code-box" aria-label="Generated pairing code">
              {issuedCode}
            </div>
          )}
          <div className="lc-row">
            <button
              type="button"
              className="lc-btn"
              disabled={busy || !inviteUsername.trim()}
              onClick={() => void handleCreateFirstInvite()}
            >
              Generate Invite Code
            </button>
            <button
              type="button"
              className="lc-btn lc-btn-secondary"
              onClick={() => void handleFinish()}
            >
              Finish Setup &amp; Open Manager
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
