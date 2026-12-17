import { useState } from 'react';
import type { ClientAssignableRole } from '@liberty-connect/protocol';
import type { HostSnapshotView, LibertyConnectHostApi } from '../types.js';

type TabId = 'overview' | 'devices' | 'wallet' | 'commands' | 'apps' | 'calibration';

interface ManagerDashboardProps {
  api: LibertyConnectHostApi;
  snapshot: HostSnapshotView;
  onRefresh: () => Promise<void>;
}

export function ManagerDashboard({ api, snapshot, onRefresh }: ManagerDashboardProps) {
  const [tab, setTab] = useState<TabId>('overview');
  const [newKey, setNewKey] = useState('');
  const [inviteUser, setInviteUser] = useState('');
  const [inviteDev, setInviteDev] = useState<'phone' | 'tablet' | 'any'>('any');
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [walletUid, setWalletUid] = useState('');
  const [walletAmount, setWalletAmount] = useState('250');
  const [walletMemo, setWalletMemo] = useState('Shift Bonus');
  const [cmdText, setCmdText] = useState(':h Welcome to Liberty Connect');
  const [domainsInput, setDomainsInput] = useState(
    snapshot.serverConfig.approvedCustomAppDomains.join(', '),
  );
  const [appHtml, setAppHtml] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runAction(fn: () => Promise<void>) {
    setError(null);
    setNotice(null);
    try {
      await fn();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div>
      <nav className="lc-tabs" aria-label="Manager sections">
        {(
          [
            ['overview', 'Overview'],
            ['devices', 'Players & Invites'],
            ['wallet', 'RP Wallet'],
            ['commands', 'Commands'],
            ['apps', 'Mini-Apps'],
            ['calibration', 'Map Sync'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`lc-tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {error && (
        <div className="lc-alert lc-alert-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="lc-alert lc-alert-ok" role="status">
          {notice}
        </div>
      )}

      {tab === 'overview' && (
        <div className="lc-grid">
          <div className="lc-card">
            <h2>Live Server Status</h2>
            <p>
              <strong>Server Code:</strong> {snapshot.serverId ?? 'Not created yet'}
            </p>
            <p>
              <strong>Live Sync:</strong>{' '}
              {snapshot.pollingActive
                ? 'Active'
                : snapshot.standaloneMode
                  ? 'Standalone Mode'
                  : 'Standby'}
            </p>
            <p>
              <strong>Server:</strong> {snapshot.serverInfo.serverName ?? 'Waiting for ER:LC Feed'}
            </p>
            <p>
              <strong>Players:</strong> {snapshot.serverInfo.currentPlayers} /{' '}
              {snapshot.serverInfo.maxPlayers}
            </p>
            <p>
              <strong>Last Sync:</strong>{' '}
              {snapshot.erlcTelemetry.lastSyncAt
                ? new Date(snapshot.erlcTelemetry.lastSyncAt).toLocaleTimeString()
                : 'Never'}
            </p>
            {snapshot.erlcTelemetry.lastErrorCode === 4000 && (
              <div className="lc-alert lc-alert-error">
                ER:LC Error 4000: Enable Remote Server Management / Trusted IP in ER:LC Server
                Settings.
              </div>
            )}
            <div className="lc-row">
              <button
                type="button"
                className="lc-btn"
                onClick={() =>
                  void runAction(async () => {
                    await api.startPolling();
                    setNotice('Live sync started.');
                  })
                }
              >
                Start Live Sync
              </button>
              <button
                type="button"
                className="lc-btn lc-btn-secondary"
                onClick={() =>
                  void runAction(async () => {
                    await api.stopPolling();
                    setNotice('Live sync paused.');
                  })
                }
              >
                Pause Sync
              </button>
              <button
                type="button"
                className="lc-btn lc-btn-secondary"
                onClick={() =>
                  void runAction(async () => {
                    const info = await api.testErlcConnection();
                    setNotice(
                      `Connected to ${info.serverName} (${info.currentPlayers}/${info.maxPlayers}).`,
                    );
                  })
                }
              >
                Test Connection
              </button>
            </div>
          </div>

          <div className="lc-card">
            <h2>ER:LC Server-Key</h2>
            <p>
              <strong>Status:</strong>{' '}
              {snapshot.vaultStatus.hasServerKey ? 'Saved securely on this PC' : 'Not set'}
            </p>
            <div className="lc-field">
              <label htmlFor="mgr-server-key">Set / Replace Server-Key</label>
              <input
                id="mgr-server-key"
                type="password"
                className="lc-input"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
              />
            </div>
            <div className="lc-row">
              <button
                type="button"
                className="lc-btn"
                disabled={!newKey.trim()}
                onClick={() =>
                  void runAction(async () => {
                    await api.setServerKey(newKey);
                    setNewKey('');
                    setNotice('Server-Key saved.');
                  })
                }
              >
                Save Key
              </button>
              <button
                type="button"
                className="lc-btn lc-btn-danger"
                onClick={() =>
                  void runAction(async () => {
                    await api.clearServerKey();
                    setNotice('Server-Key removed.');
                  })
                }
              >
                Remove Key
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'devices' && (
        <div className="lc-grid">
          <div className="lc-card">
            <h2>Invite a Player</h2>
            <div className="lc-field">
              <label htmlFor="inv-user">Roblox Username</label>
              <input
                id="inv-user"
                className="lc-input"
                value={inviteUser}
                onChange={(e) => setInviteUser(e.target.value)}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="inv-dev">Device Type</label>
              <select
                id="inv-dev"
                className="lc-select"
                value={inviteDev}
                onChange={(e) => setInviteDev(e.target.value as 'phone' | 'tablet' | 'any')}
              >
                <option value="any">Any</option>
                <option value="phone">Phone</option>
                <option value="tablet">Tablet</option>
              </select>
            </div>
            <button
              type="button"
              className="lc-btn"
              disabled={!inviteUser.trim()}
              onClick={() =>
                void runAction(async () => {
                  const res = await api.createInvite({
                    username: inviteUser,
                    deviceType: inviteDev,
                    ttlMinutes: 10,
                  });
                  setIssuedCode(res.code);
                  setNotice(`Invite created for ${res.username}.`);
                })
              }
            >
              Generate Invite (10m)
            </button>
            {issuedCode && <div className="lc-code-box">{issuedCode}</div>}
          </div>

          <div className="lc-card">
            <h2>Paired Players &amp; Roles</h2>
            {snapshot.pairedDevices.length === 0 ? (
              <p className="lc-subtitle">No players paired yet.</p>
            ) : (
              <table className="lc-table">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>Device</th>
                    <th>Role</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.pairedDevices.map((dev) => (
                    <tr key={dev.uid}>
                      <td>{dev.username}</td>
                      <td>
                        {dev.deviceName} ({dev.deviceType})
                      </td>
                      <td>
                        <select
                          aria-label={`Role for ${dev.username}`}
                          className="lc-select"
                          value={dev.overrideRole ?? dev.role}
                          onChange={(e) =>
                            void runAction(async () => {
                              await api.setUserRole({
                                uid: dev.uid,
                                overrideRole: e.target.value as ClientAssignableRole,
                              });
                              setNotice(`Updated role for ${dev.username}.`);
                            })
                          }
                        >
                          <option value="civilian">Civilian</option>
                          <option value="police">Police / Sheriff</option>
                          <option value="fire_ems">Fire / EMS</option>
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="lc-btn lc-btn-danger"
                          onClick={() =>
                            void runAction(async () => {
                              await api.revokeDevice(dev.uid);
                              setNotice(`Removed ${dev.username}.`);
                            })
                          }
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === 'wallet' && (
        <div className="lc-card">
          <h2>Roleplay Points Manager</h2>
          <p className="lc-subtitle">
            Companion Roleplay Points — not Roblox Robux or real currency.
          </p>
          <div className="lc-grid">
            <div className="lc-field">
              <label htmlFor="wal-uid">Player ID</label>
              <input
                id="wal-uid"
                className="lc-input"
                value={walletUid}
                onChange={(e) => setWalletUid(e.target.value)}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="wal-amt">Amount</label>
              <input
                id="wal-amt"
                type="number"
                className="lc-input"
                value={walletAmount}
                onChange={(e) => setWalletAmount(e.target.value)}
              />
            </div>
            <div className="lc-field">
              <label htmlFor="wal-memo">Reason</label>
              <input
                id="wal-memo"
                className="lc-input"
                value={walletMemo}
                onChange={(e) => setWalletMemo(e.target.value)}
              />
            </div>
          </div>
          <button
            type="button"
            className="lc-btn"
            disabled={!walletUid.trim()}
            onClick={() =>
              void runAction(async () => {
                await api.grantWalletPoints({
                  toUid: walletUid.trim(),
                  amount: Number(walletAmount),
                  memo: walletMemo,
                });
                setNotice(`Sent ${walletAmount} RP points to ${walletUid}.`);
              })
            }
          >
            Send RP Points
          </button>
        </div>
      )}

      {tab === 'commands' && (
        <div className="lc-card">
          <h2>Server Commands &amp; History</h2>
          <div className="lc-row">
            <input
              aria-label="Remote command"
              className="lc-input"
              value={cmdText}
              onChange={(e) => setCmdText(e.target.value)}
            />
            <button
              type="button"
              className="lc-btn"
              onClick={() =>
                void runAction(async () => {
                  const r = await api.executeCommand(cmdText);
                  setNotice(`Command sent (${r.receiptId}).`);
                })
              }
            >
              Send Command
            </button>
          </div>
          <table className="lc-table">
            <thead>
              <tr>
                <th>Command</th>
                <th>Accepted</th>
                <th>In Command Log</th>
                <th>In-Game Status</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.commandReceipts.map((r) => (
                <tr key={r.receiptId}>
                  <td>{r.command}</td>
                  <td>{r.apiAccepted ? 'Yes' : `No (${r.erlcErrorCode ?? 'Err'})`}</td>
                  <td>{r.observedInCommandLog ? 'Yes' : 'Pending'}</td>
                  <td>{r.inGameVisibleEffectVerified ? 'Confirmed' : 'Unconfirmed'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'apps' && (
        <div className="lc-grid">
          <div className="lc-card">
            <h2>Allowed Web Domains</h2>
            <div className="lc-field">
              <label htmlFor="dom-list">Comma-Separated Public Domains</label>
              <input
                id="dom-list"
                className="lc-input"
                value={domainsInput}
                onChange={(e) => setDomainsInput(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="lc-btn"
              onClick={() =>
                void runAction(async () => {
                  const list = domainsInput
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  await api.updateServerConfig({ approvedCustomAppDomains: list });
                  setNotice('Saved allowed domains.');
                })
              }
            >
              Save Domains
            </button>

            <h3>Published Mini-Apps ({snapshot.customApps.length})</h3>
            {snapshot.customApps.map((app) => (
              <div key={app.appId} className="lc-row">
                <span>
                  <strong>{app.name}</strong> v{app.version}
                </span>
                <button
                  type="button"
                  className="lc-btn lc-btn-danger"
                  onClick={() =>
                    void runAction(async () => {
                      await api.removeCustomApp(app.appId);
                      setNotice(`Removed ${app.name}.`);
                    })
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="lc-card">
            <h2>Publish Mini-App (.lcapp.html)</h2>
            <div className="lc-field">
              <label htmlFor="lcapp-src">Paste Mini-App File</label>
              <textarea
                id="lcapp-src"
                className="lc-textarea"
                value={appHtml}
                onChange={(e) => setAppHtml(e.target.value)}
                placeholder="Paste .lcapp.html source here..."
              />
            </div>
            <button
              type="button"
              className="lc-btn"
              disabled={!appHtml.trim()}
              onClick={() =>
                void runAction(async () => {
                  const pub = await api.publishCustomApp(appHtml);
                  setAppHtml('');
                  setNotice(`Published ${pub.name}.`);
                })
              }
            >
              Publish Mini-App
            </button>
          </div>
        </div>
      )}

      {tab === 'calibration' && (
        <div className="lc-card">
          <h2>Automatic Map Sync</h2>
          <p>
            <strong>Status:</strong>{' '}
            <span
              className={`lc-badge ${snapshot.calibration.verified ? 'lc-badge-ok' : 'lc-badge-warn'}`}
            >
              {snapshot.calibration.verified ? 'Verified' : 'Unverified'}
            </span>
          </p>
          <p>
            <strong>Anchors Collected:</strong> {snapshot.calibration.anchorCount}
          </p>
          {snapshot.calibration.calibration ? (
            <>
              <p>
                <strong>Accuracy:</strong>{' '}
                {snapshot.calibration.calibration.rmsResidualPx.toFixed(1)} px average
              </p>
              <p>
                <strong>Last Synced:</strong>{' '}
                {new Date(snapshot.calibration.calibration.verifiedAt).toLocaleString()}
              </p>
            </>
          ) : (
            <p className="lc-subtitle">
              Live player map pins stay hidden until enough road/postal points match automatically.
            </p>
          )}
          <button
            type="button"
            className="lc-btn lc-btn-danger"
            onClick={() =>
              void runAction(async () => {
                await api.resetCalibration();
                setNotice('Map sync reset.');
              })
            }
          >
            Reset Map Sync
          </button>
        </div>
      )}
    </div>
  );
}
