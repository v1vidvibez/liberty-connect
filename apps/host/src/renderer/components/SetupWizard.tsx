import { useState } from 'react';
import type { HostSnapshotView, LibertyConnectHostApi } from '../types.js';

interface SetupWizardProps {
  api: LibertyConnectHostApi;
  snapshot: HostSnapshotView;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}

export function SetupWizard({ api, snapshot, onRefresh, onClose }: SetupWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [serverName, setServerName] = useState(
    snapshot.serverConfig.serverName === 'Liberty Connect Private Server'
      ? ''
      : snapshot.serverConfig.serverName,
  );
  const [serverKey, setServerKey] = useState('');
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteDeviceType, setInviteDeviceType] = useState<'phone' | 'tablet' | 'any'>('any');
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleQuickStart() {
    if (serverName.trim().length < 2) {
      setErrorMsg('Please enter your server name.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.quickStartServer(serverName.trim());
      await onRefresh();
      setStatusMsg(`Server created! Share Server Code ${res.serverId} with your players.`);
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
        `Connected to ${info.serverName} (${info.currentPlayers}/${info.maxPlayers} players online).`,
      );
      setStep(3);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSkipKey() {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.skipToStandalone();
      await onRefresh();
      setStatusMsg('Ready to use without an ER:LC key. You can add one anytime in Settings.');
      setStep(3);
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
      setStatusMsg(`Invite ready for ${issued.username} (expires in 15 minutes).`);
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
    <section className="lc-card" aria-label="Quick Server Setup">
      <div className="lc-row">
        <h2>Quick Server Setup</h2>
        {snapshot.serverId && <span className="lc-badge">Server Code: {snapshot.serverId}</span>}
      </div>

      <div className="lc-wizard-steps" role="tablist" aria-label="Setup steps">
        <div className={`lc-wizard-step ${step === 1 ? 'active' : ''}`}>1. Name Your Server</div>
        <div className={`lc-wizard-step ${step === 2 ? 'active' : ''}`}>2. ER:LC Link (Optional)</div>
        <div className={`lc-wizard-step ${step === 3 ? 'active' : ''}`}>3. Invite Players</div>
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
            Enter a name for your private server to get started. Players will still be able to use
            Phone and Tablet even when you close this window.
          </p>
          <div className="lc-field">
            <label htmlFor="wiz-server-name">Server Name</label>
            <input
              id="wiz-server-name"
              className="lc-input"
              placeholder="e.g. Liberty County Roleplay"
              value={serverName}
              onChange={(e) => setServerName(e.target.value)}
            />
          </div>
          <div className="lc-row">
            <button
              type="button"
              className="lc-btn"
              disabled={busy}
              onClick={() => void handleQuickStart()}
            >
              Create Server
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
            Want live in-game player locations and remote commands? Paste your key from{' '}
            <strong>Server Settings -&gt; ER:LC API</strong> in-game. It stays encrypted on this PC
            only.
          </p>
          <div className="lc-field">
            <label htmlFor="erlc-server-key">ER:LC Server-Key (Optional)</label>
            <input
              id="erlc-server-key"
              className="lc-input"
              type="password"
              placeholder="Paste ER:LC Server-Key"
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
              Save &amp; Connect ER:LC
            </button>
            <button
              type="button"
              className="lc-btn lc-btn-secondary"
              disabled={busy}
              onClick={() => void handleSkipKey()}
            >
              Skip (Use Without Key)
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div>
          <p className="lc-subtitle">
            Create an invite code for a player by typing their exact Roblox username.
          </p>
          <div className="lc-grid">
            <div className="lc-field">
              <label htmlFor="wiz-username">Roblox Username</label>
              <input
                id="wiz-username"
                className="lc-input"
                placeholder="e.g. OfficerAlex"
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
            <div className="lc-code-box" aria-label="Generated invite code">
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
              Open Manager
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
