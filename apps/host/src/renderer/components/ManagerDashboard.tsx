import { useMemo, useState, type ChangeEvent } from 'react';
import {
  LCAPP_SANDBOX_ATTR,
  parseAndValidateLcAppHtml,
  type AccountStatus,
  type AgencyType,
  type ClientAssignableRole,
  type CustomAppPermission,
  type ManagedAccount,
} from '@liberty-connect/protocol';
import type { HostSnapshotView, LibertyConnectHostApi } from '../types.js';
import {
  APP_ICON_COLORS,
  APP_ICON_GLYPHS,
  buildStarterLcAppHtml,
  generateLcAppAiPrompt,
} from '../utils/aiPromptGenerator.js';

type TabId = 'overview' | 'devices' | 'wallet' | 'commands' | 'apps' | 'updates' | 'calibration';

interface ManagerDashboardProps {
  api: LibertyConnectHostApi;
  snapshot: HostSnapshotView;
  onRefresh: () => Promise<void>;
}

const AGENCY_LABELS: Record<AgencyType, string> = {
  civilian: 'Civilian',
  pd: 'Police (PD)',
  sheriff: 'Sheriff',
  fire: 'Fire',
  ems: 'EMS',
};

const AGENCY_ACCESS_HINT: Record<AgencyType, string> = {
  civilian: 'Phone companion access',
  pd: 'Police MDT, CAD & Records access',
  sheriff: 'Sheriff MDT, CAD & Records access',
  fire: 'Fire Dispatch & Responder tools',
  ems: 'EMS Dispatch & Responder tools',
};

export function ManagerDashboard({ api, snapshot, onRefresh }: ManagerDashboardProps) {
  const [tab, setTab] = useState<TabId>('overview');
  const [newKey, setNewKey] = useState('');

  // Account Editor state
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [acctUsername, setAcctUsername] = useState('');
  const [acctCallsign, setAcctCallsign] = useState('');
  const [acctBadge, setAcctBadge] = useState('');
  const [acctAgency, setAcctAgency] = useState<AgencyType>('civilian');
  const [acctWallet, setAcctWallet] = useState('500');
  const [acctStatus, setAcctStatus] = useState<AccountStatus>('active');
  const [acctNotes, setAcctNotes] = useState('');
  const [acctSearch, setAcctSearch] = useState('');

  // Invites & Wallet & Commands state
  const [inviteUser, setInviteUser] = useState('');
  const [inviteDev, setInviteDev] = useState<'phone' | 'tablet' | 'any'>('any');
  const [issuedCode, setIssuedCode] = useState<string | null>(null);
  const [walletUid, setWalletUid] = useState('');
  const [walletAmount, setWalletAmount] = useState('250');
  const [walletMemo, setWalletMemo] = useState('Shift Bonus');
  const [cmdText, setCmdText] = useState(':h Welcome to Liberty Connect');

  // App Studio state
  const [studioAppName, setStudioAppName] = useState('Patrol Checklist');
  const [studioIdea, setStudioIdea] = useState(
    'A quick patrol shift checklist with radio check and equipment inspection items.',
  );
  const [studioColorId, setStudioColorId] = useState<string>('cobalt');
  const [studioGlyph, setStudioGlyph] = useState<string>('📋');
  const [studioAllowStorage, setStudioAllowStorage] = useState<boolean>(true);
  const [generatedPrompt, setGeneratedPrompt] = useState('');
  const [domainsInput, setDomainsInput] = useState(
    snapshot.serverConfig.approvedCustomAppDomains.join(', '),
  );
  const [appHtml, setAppHtml] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string>('Sandbox Preview');

  // Software Update state
  const [updVersion, setUpdVersion] = useState('iOS 27.1');
  const [updBuild, setUpdBuild] = useState('27B100');
  const [updTitle, setUpdTitle] = useState('Liberty Connect Phone Update');
  const [updNotes, setUpdNotes] = useState(
    'Companion performance, UI polish, and security improvements.',
  );
  const [updBundleUrl, setUpdBundleUrl] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedColor =
    APP_ICON_COLORS.find((c) => c.id === studioColorId) ?? APP_ICON_COLORS[0]!;

  const parsedAppPreview = useMemo(() => {
    const trimmed = appHtml.trim();
    if (!trimmed) {
      return { ok: false as const, error: null as string | null, parsed: null };
    }
    try {
      const parsed = parseAndValidateLcAppHtml(trimmed, {
        hostApprovedDomains: snapshot.serverConfig.approvedCustomAppDomains,
      });
      return { ok: true as const, error: null as string | null, parsed };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'Invalid .lcapp.html file.',
        parsed: null,
      };
    }
  }, [appHtml, snapshot.serverConfig.approvedCustomAppDomains]);

  const filteredAccounts = useMemo(() => {
    const q = acctSearch.trim().toLowerCase();
    if (!q) return snapshot.managedAccounts;
    return snapshot.managedAccounts.filter(
      (acct) =>
        acct.username.toLowerCase().includes(q) ||
        acct.callsign.toLowerCase().includes(q) ||
        acct.badgeNumber.toLowerCase().includes(q) ||
        AGENCY_LABELS[acct.agency].toLowerCase().includes(q),
    );
  }, [acctSearch, snapshot.managedAccounts]);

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

  function resetAccountForm() {
    setEditingUid(null);
    setAcctUsername('');
    setAcctCallsign('');
    setAcctBadge('');
    setAcctAgency('civilian');
    setAcctWallet('500');
    setAcctStatus('active');
    setAcctNotes('');
  }

  function startEditAccount(acct: ManagedAccount) {
    setEditingUid(acct.uid);
    setAcctUsername(acct.username);
    setAcctCallsign(acct.callsign);
    setAcctBadge(acct.badgeNumber);
    setAcctAgency(acct.agency);
    setAcctWallet(String(acct.walletBalance));
    setAcctStatus(acct.status);
    setAcctNotes(acct.notes);
    setError(null);
    setNotice(`Editing account for ${acct.username}.`);
  }

  function handleGeneratePrompt() {
    setError(null);
    const perms: CustomAppPermission[] = studioAllowStorage ? ['storage.local'] : [];
    const prompt = generateLcAppAiPrompt({
      appName: studioAppName,
      idea: studioIdea,
      iconColor: selectedColor.hex,
      iconGlyph: studioGlyph,
      permissions: perms,
      approvedDomains: snapshot.serverConfig.approvedCustomAppDomains,
    });
    setGeneratedPrompt(prompt);
    setNotice('AI prompt ready! Copy and paste it into your favorite AI assistant.');
  }

  async function openSandboxedPreview(rawHtml: string, label: string) {
    const staged = await api.stageAppPreview(rawHtml);
    setPreviewUrl(staged.url);
    setPreviewLabel(label);
  }

  async function handleLoadStarterTemplate() {
    setError(null);
    try {
      const perms: CustomAppPermission[] = studioAllowStorage ? ['storage.local'] : [];
      const html = buildStarterLcAppHtml({
        appName: studioAppName,
        idea: studioIdea,
        iconColor: selectedColor.hex,
        iconGlyph: studioGlyph,
        permissions: perms,
        approvedDomains: snapshot.serverConfig.approvedCustomAppDomains,
      });
      setAppHtml(html);
      await openSandboxedPreview(
        html,
        `${studioAppName.trim() || 'Starter App'} (Draft Preview)`,
      );
      setNotice('Starter template loaded into live sandbox preview.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to preview starter template.');
    }
  }

  async function handleCopyPrompt() {
    if (!generatedPrompt) return;
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setNotice('AI prompt copied to clipboard.');
    } catch {
      setNotice('Prompt ready — select and copy from the box below.');
    }
  }

  async function handleImportAppFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setAppHtml(text);
      const validated = parseAndValidateLcAppHtml(text, {
        hostApprovedDomains: snapshot.serverConfig.approvedCustomAppDomains,
      });
      await openSandboxedPreview(
        text,
        `${validated.manifest.name} v${validated.manifest.version}`,
      );
      setError(null);
      setNotice(`Loaded ${file.name} into sandbox preview.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load .lcapp.html file.');
    } finally {
      event.target.value = '';
    }
  }

  const pendingGlobalUpdate = Boolean(
    snapshot.globalSoftwareUpdate &&
      snapshot.globalSoftwareUpdate.releaseId !== snapshot.publishedSoftwareUpdate?.releaseId,
  );

  return (
    <div>
      <nav className="lc-tabs" aria-label="Manager sections">
        {(
          [
            ['overview', 'Overview'],
            ['devices', 'Accounts & Invites'],
            ['wallet', 'RP Wallet'],
            ['commands', 'Commands'],
            ['apps', 'App Studio'],
            ['updates', pendingGlobalUpdate ? 'Software Updates (1)' : 'Software Updates'],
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
              <strong>Managed Accounts:</strong> {snapshot.managedAccounts.length}
            </p>
            <p>
              <strong>Published Phone Apps:</strong> {snapshot.customApps.length}
            </p>
            <p>
              <strong>Phone Software Update:</strong>{' '}
              {pendingGlobalUpdate && snapshot.globalSoftwareUpdate
                ? `${snapshot.globalSoftwareUpdate.version} ready to send`
                : snapshot.publishedSoftwareUpdate
                  ? `${snapshot.publishedSoftwareUpdate.version} live on server`
                  : 'iOS 27 (Up to date)'}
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
        <div className="lc-stack">
          <div className="lc-card">
            <div className="lc-card-header">
              <div>
                <h2>{editingUid ? 'Edit Player Account' : 'Create Player Account'}</h2>
                <p className="lc-subtitle">
                  Assign departments, callsigns, badges, RP wallet balances, and access status.
                </p>
              </div>
              <span className={`lc-agency-pill lc-agency-${acctAgency}`}>
                {AGENCY_LABELS[acctAgency]} — {AGENCY_ACCESS_HINT[acctAgency]}
              </span>
            </div>

            <div className="lc-form-grid">
              <div className="lc-field">
                <label htmlFor="acct-username">Roblox Username</label>
                <input
                  id="acct-username"
                  className="lc-input"
                  placeholder="e.g. DeputyJordan"
                  value={acctUsername}
                  onChange={(e) => setAcctUsername(e.target.value)}
                />
              </div>

              <div className="lc-field">
                <label htmlFor="acct-callsign">Callsign</label>
                <input
                  id="acct-callsign"
                  className="lc-input"
                  placeholder="e.g. 1-L-12, Engine 4, Medic 2"
                  value={acctCallsign}
                  onChange={(e) => setAcctCallsign(e.target.value)}
                />
              </div>

              <div className="lc-field">
                <label htmlFor="acct-badge">Badge #</label>
                <input
                  id="acct-badge"
                  className="lc-input"
                  placeholder="e.g. 412"
                  value={acctBadge}
                  onChange={(e) => setAcctBadge(e.target.value)}
                />
              </div>

              <div className="lc-field">
                <label htmlFor="acct-agency">Department / Agency</label>
                <select
                  id="acct-agency"
                  className="lc-select"
                  value={acctAgency}
                  onChange={(e) => setAcctAgency(e.target.value as AgencyType)}
                >
                  <option value="civilian">Civilian</option>
                  <option value="pd">Police (PD)</option>
                  <option value="sheriff">Sheriff</option>
                  <option value="fire">Fire</option>
                  <option value="ems">EMS</option>
                </select>
              </div>

              <div className="lc-field">
                <label htmlFor="acct-wallet">RP Wallet Balance</label>
                <input
                  id="acct-wallet"
                  type="number"
                  min={0}
                  className="lc-input"
                  value={acctWallet}
                  onChange={(e) => setAcctWallet(e.target.value)}
                />
              </div>

              <div className="lc-field">
                <label htmlFor="acct-status">Account Status</label>
                <select
                  id="acct-status"
                  className="lc-select"
                  value={acctStatus}
                  onChange={(e) => setAcctStatus(e.target.value as AccountStatus)}
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>

            <div className="lc-field">
              <label htmlFor="acct-notes">Notes</label>
              <input
                id="acct-notes"
                className="lc-input"
                placeholder="Optional division, rank, or server owner notes..."
                value={acctNotes}
                onChange={(e) => setAcctNotes(e.target.value)}
              />
            </div>

            <div className="lc-row">
              <button
                type="button"
                className="lc-btn"
                data-testid="save-account-btn"
                disabled={acctUsername.trim().length < 2}
                onClick={() =>
                  void runAction(async () => {
                    const parsedWallet = Math.max(0, Math.trunc(Number(acctWallet) || 0));
                    if (editingUid) {
                      const updated = await api.updateAccount({
                        uid: editingUid,
                        username: acctUsername.trim(),
                        callsign: acctCallsign.trim(),
                        badgeNumber: acctBadge.trim(),
                        agency: acctAgency,
                        walletBalance: parsedWallet,
                        status: acctStatus,
                        notes: acctNotes.trim(),
                      });
                      resetAccountForm();
                      setNotice(
                        `Saved account ${updated.username} (${AGENCY_LABELS[updated.agency]}).`,
                      );
                    } else {
                      const created = await api.createAccount({
                        username: acctUsername.trim(),
                        callsign: acctCallsign.trim(),
                        badgeNumber: acctBadge.trim(),
                        agency: acctAgency,
                        walletBalance: parsedWallet,
                        status: acctStatus,
                        notes: acctNotes.trim(),
                      });
                      resetAccountForm();
                      setNotice(
                        `Created account ${created.username} (${AGENCY_LABELS[created.agency]}).`,
                      );
                    }
                  })
                }
              >
                {editingUid ? 'Save Changes' : 'Create Account'}
              </button>
              {editingUid && (
                <button
                  type="button"
                  className="lc-btn lc-btn-secondary"
                  onClick={resetAccountForm}
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </div>

          <div className="lc-card">
            <div className="lc-card-header">
              <h2>Player Accounts ({snapshot.managedAccounts.length})</h2>
              <input
                aria-label="Filter player accounts"
                className="lc-input lc-glyph-input"
                placeholder="Search..."
                value={acctSearch}
                onChange={(e) => setAcctSearch(e.target.value)}
              />
            </div>

            {filteredAccounts.length === 0 ? (
              <p className="lc-subtitle">
                No player accounts yet. Create one above to assign departments, callsigns, and RP
                balances.
              </p>
            ) : (
              <div className="lc-table-wrap">
                <table className="lc-table" data-testid="managed-accounts-table">
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th>Callsign / Badge</th>
                      <th>Department</th>
                      <th>RP Wallet</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAccounts.map((acct) => (
                      <tr key={acct.uid} data-testid={`account-row-${acct.username}`}>
                        <td>
                          <strong>{acct.username}</strong>
                          {acct.notes && <div className="lc-muted-cell">{acct.notes}</div>}
                        </td>
                        <td>
                          <div>{acct.callsign || '—'}</div>
                          {acct.badgeNumber && (
                            <div className="lc-muted-cell">Badge #{acct.badgeNumber}</div>
                          )}
                        </td>
                        <td>
                          <span className={`lc-agency-pill lc-agency-${acct.agency}`}>
                            {AGENCY_LABELS[acct.agency]}
                          </span>
                        </td>
                        <td>${acct.walletBalance.toLocaleString()} RP</td>
                        <td>
                          <span
                            className={`lc-badge ${acct.status === 'active' ? 'lc-badge-ok' : 'lc-badge-danger'}`}
                          >
                            {acct.status === 'active' ? 'Active' : 'Suspended'}
                          </span>
                        </td>
                        <td>
                          <div className="lc-row">
                            <button
                              type="button"
                              className="lc-btn lc-btn-secondary lc-btn-sm"
                              onClick={() => startEditAccount(acct)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className={`lc-btn lc-btn-sm ${acct.status === 'active' ? 'lc-btn-secondary' : 'lc-btn-ok'}`}
                              onClick={() =>
                                void runAction(async () => {
                                  const nextStatus: AccountStatus =
                                    acct.status === 'active' ? 'suspended' : 'active';
                                  await api.updateAccount({
                                    uid: acct.uid,
                                    status: nextStatus,
                                  });
                                  setNotice(
                                    nextStatus === 'suspended'
                                      ? `Suspended ${acct.username}.`
                                      : `Reactivated ${acct.username}.`,
                                  );
                                })
                              }
                            >
                              {acct.status === 'active' ? 'Suspend' : 'Reactivate'}
                            </button>
                            <button
                              type="button"
                              className="lc-btn lc-btn-danger lc-btn-sm"
                              onClick={() =>
                                void runAction(async () => {
                                  await api.deleteAccount(acct.uid);
                                  if (editingUid === acct.uid) resetAccountForm();
                                  setNotice(`Deleted account ${acct.username}.`);
                                })
                              }
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="lc-grid">
            <div className="lc-card">
              <h2>Invite a Player</h2>
              <div className="lc-field">
                <label htmlFor="inv-user">Invite Roblox Username</label>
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
              <h2>Paired Devices</h2>
              {snapshot.pairedDevices.length === 0 ? (
                <p className="lc-subtitle">No player devices paired yet.</p>
              ) : (
                <div className="lc-table-wrap">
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
                              className="lc-btn lc-btn-danger lc-btn-sm"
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
                </div>
              )}
            </div>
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
              <label htmlFor="wal-uid">Player Username or ID</label>
              <input
                id="wal-uid"
                className="lc-input"
                placeholder="e.g. DeputyJordan"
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
        <div className="lc-stack">
          <div className="lc-studio-grid">
            <div className="lc-card">
              <h2>AI Custom App Creator</h2>
              <p className="lc-subtitle">
                Describe the app you want for players&apos; phones, generate a ready-to-use AI
                prompt, and publish the finished <code>.lcapp.html</code> to your server&apos;s
                Phone App Store.
              </p>

              <div className="lc-field">
                <label htmlFor="studio-app-name">App Name</label>
                <input
                  id="studio-app-name"
                  className="lc-input"
                  value={studioAppName}
                  onChange={(e) => setStudioAppName(e.target.value)}
                  placeholder="e.g. Patrol Checklist"
                />
              </div>

              <div className="lc-field">
                <label htmlFor="studio-app-idea">App Idea (Plain English)</label>
                <textarea
                  id="studio-app-idea"
                  className="lc-textarea"
                  value={studioIdea}
                  onChange={(e) => setStudioIdea(e.target.value)}
                  placeholder="Describe what the app should do on players' phones..."
                />
              </div>

              <div className="lc-field">
                <label>Icon Color</label>
                <div className="lc-swatch-row" role="radiogroup" aria-label="Icon Color">
                  {APP_ICON_COLORS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-label={preset.label}
                      aria-checked={studioColorId === preset.id}
                      role="radio"
                      className={`lc-swatch lc-swatch-${preset.id} ${studioColorId === preset.id ? 'active' : ''}`}
                      onClick={() => setStudioColorId(preset.id)}
                    />
                  ))}
                </div>
              </div>

              <div className="lc-field">
                <label htmlFor="studio-icon-glyph">Icon Emoji / Glyph</label>
                <div className="lc-row">
                  {APP_ICON_GLYPHS.map((glyph) => (
                    <button
                      key={glyph}
                      type="button"
                      className={`lc-glyph-btn ${studioGlyph === glyph ? 'active' : ''}`}
                      onClick={() => setStudioGlyph(glyph)}
                    >
                      {glyph}
                    </button>
                  ))}
                  <input
                    id="studio-icon-glyph"
                    className="lc-input lc-glyph-input"
                    value={studioGlyph}
                    maxLength={4}
                    onChange={(e) => setStudioGlyph(e.target.value)}
                  />
                </div>
              </div>

              <label className="lc-checkbox-row">
                <input
                  type="checkbox"
                  checked={studioAllowStorage}
                  onChange={(e) => setStudioAllowStorage(e.target.checked)}
                />
                <span>Allow Local Storage (save app data on each player&apos;s phone)</span>
              </label>

              <div className="lc-row">
                <button
                  type="button"
                  className="lc-btn"
                  data-testid="generate-ai-prompt-btn"
                  disabled={!studioAppName.trim()}
                  onClick={handleGeneratePrompt}
                >
                  Generate AI Prompt
                </button>
                <button
                  type="button"
                  className="lc-btn lc-btn-secondary"
                  disabled={!studioAppName.trim()}
                  onClick={() => void handleLoadStarterTemplate()}
                >
                  Load Starter Template
                </button>
              </div>

              {generatedPrompt && (
                <div className="lc-field">
                  <div className="lc-card-header">
                    <label htmlFor="studio-generated-prompt">Copy-Ready AI Prompt</label>
                    <button
                      type="button"
                      className="lc-btn lc-btn-secondary lc-btn-sm"
                      onClick={() => void handleCopyPrompt()}
                    >
                      Copy Prompt
                    </button>
                  </div>
                  <textarea
                    id="studio-generated-prompt"
                    data-testid="generated-ai-prompt"
                    className="lc-textarea"
                    readOnly
                    value={generatedPrompt}
                  />
                </div>
              )}
            </div>

            <div className="lc-card">
              <h2>Preview &amp; Publish (.lcapp.html)</h2>
              <div className="lc-field">
                <label htmlFor="lcapp-file">Import .lcapp.html File</label>
                <input
                  id="lcapp-file"
                  type="file"
                  accept=".html,.lcapp.html"
                  className="lc-file-input"
                  onChange={(e) => void handleImportAppFile(e)}
                />
              </div>

              <div className="lc-field">
                <label htmlFor="lcapp-src">Paste .lcapp.html Source</label>
                <textarea
                  id="lcapp-src"
                  className="lc-textarea"
                  value={appHtml}
                  onChange={(e) => setAppHtml(e.target.value)}
                  placeholder="Paste single-file .lcapp.html code here..."
                />
              </div>

              {appHtml.trim() && (
                <div className="lc-field">
                  {parsedAppPreview.ok ? (
                    <span className="lc-badge lc-badge-ok">
                      Valid: {parsedAppPreview.parsed.manifest.name} v
                      {parsedAppPreview.parsed.manifest.version} (
                      {(parsedAppPreview.parsed.byteLength / 1024).toFixed(1)} KB)
                    </span>
                  ) : (
                    <span className="lc-badge lc-badge-danger">{parsedAppPreview.error}</span>
                  )}
                </div>
              )}

              <div className="lc-row">
                <button
                  type="button"
                  className="lc-btn lc-btn-secondary"
                  disabled={!parsedAppPreview.ok}
                  onClick={() => {
                    if (!parsedAppPreview.ok) return;
                    void runAction(async () => {
                      await openSandboxedPreview(
                        appHtml,
                        `${parsedAppPreview.parsed.manifest.name} v${parsedAppPreview.parsed.manifest.version}`,
                      );
                    });
                  }}
                >
                  Preview in Sandbox
                </button>
                <button
                  type="button"
                  className="lc-btn"
                  data-testid="publish-app-btn"
                  disabled={!parsedAppPreview.ok}
                  onClick={() =>
                    void runAction(async () => {
                      const pub = await api.publishCustomApp(appHtml);
                      await openSandboxedPreview(
                        pub.htmlSource,
                        `${pub.name} v${pub.version} (Published)`,
                      );
                      setAppHtml('');
                      setNotice(`Published "${pub.name}" to the Phone App Store.`);
                    })
                  }
                >
                  Publish to Phone App Store
                </button>
              </div>

              <div className="lc-preview-shell">
                <div className="lc-preview-bar">
                  <span>{previewLabel}</span>
                  <span>Sandboxed Phone Preview</span>
                </div>
                {previewUrl ? (
                  <iframe
                    title="Custom app sandbox preview"
                    className="lc-studio-iframe"
                    sandbox={LCAPP_SANDBOX_ATTR}
                    src={previewUrl}
                  />
                ) : (
                  <div className="lc-preview-empty">
                    Paste a .lcapp.html file or click Load Starter Template to preview safely
                    before publishing.
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="lc-grid">
            <div className="lc-card">
              <h2>Published Phone Store Apps ({snapshot.customApps.length})</h2>
              {snapshot.customApps.length === 0 ? (
                <p className="lc-subtitle">
                  No custom apps published yet. Create and publish one above for your players.
                </p>
              ) : (
                snapshot.customApps.map((app) => (
                  <div key={app.appId} className="lc-app-item">
                    <div>
                      <strong>{app.name}</strong>{' '}
                      <span className="lc-muted-cell">v{app.version}</span>
                      <div className="lc-muted-cell">{app.description}</div>
                    </div>
                    <div className="lc-row">
                      <button
                        type="button"
                        className="lc-btn lc-btn-secondary lc-btn-sm"
                        onClick={() => {
                          void runAction(async () => {
                            await openSandboxedPreview(
                              app.htmlSource,
                              `${app.name} v${app.version} (Published)`,
                            );
                          });
                        }}
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        className="lc-btn lc-btn-danger lc-btn-sm"
                        onClick={() =>
                          void runAction(async () => {
                            await api.removeCustomApp(app.appId);
                            setNotice(`Unpublished ${app.name}.`);
                          })
                        }
                      >
                        Unpublish
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="lc-card">
              <h2>Allowed Web Domains (Optional)</h2>
              <p className="lc-subtitle">
                Leave blank for fully offline custom apps. Only add public domains you trust.
              </p>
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
                className="lc-btn lc-btn-secondary"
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
            </div>
          </div>
        </div>
      )}

      {tab === 'updates' && (
        <div className="lc-stack">
          <div className="lc-grid">
            <div className="lc-card">
              <h2>Incoming Developer Update</h2>
              {snapshot.globalSoftwareUpdate ? (
                <>
                  <p>
                    <strong>Version:</strong> {snapshot.globalSoftwareUpdate.version} (Build{' '}
                    {snapshot.globalSoftwareUpdate.buildNumber})
                  </p>
                  <p>
                    <strong>Title:</strong> {snapshot.globalSoftwareUpdate.title}
                  </p>
                  <p>
                    <strong>Size:</strong> {snapshot.globalSoftwareUpdate.sizeLabel}
                  </p>
                  <p className="lc-subtitle">{snapshot.globalSoftwareUpdate.releaseNotes}</p>
                  <div className="lc-row">
                    <button
                      type="button"
                      className="lc-btn"
                      onClick={() =>
                        void runAction(async () => {
                          const approved = await api.approveSoftwareUpdate();
                          setNotice(
                            `Approved ${approved.version} — players can now install it in Settings > General > Software Update.`,
                          );
                        })
                      }
                    >
                      Update Server &amp; Send to Phones
                    </button>
                  </div>
                </>
              ) : (
                <p className="lc-subtitle">
                  No pending developer release in the global feed. Import an update-manifest.json
                  file or compose an update below.
                </p>
              )}
              <div className="lc-row" style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="lc-btn lc-btn-secondary"
                  onClick={() =>
                    void runAction(async () => {
                      const res = await api.importUpdateManifest();
                      if (!res.canceled && res.release) {
                        setNotice(
                          `Loaded manifest ${res.release.version} (${res.release.buildNumber}). Click "Update Server & Send to Phones" to roll it out.`,
                        );
                      }
                    })
                  }
                >
                  Import Manifest JSON
                </button>
              </div>
            </div>

            <div className="lc-card">
              <h2>Active Server Rollout (Sent to Phones)</h2>
              {snapshot.publishedSoftwareUpdate ? (
                <>
                  <p>
                    <strong>Live Version:</strong> {snapshot.publishedSoftwareUpdate.version} (Build{' '}
                    {snapshot.publishedSoftwareUpdate.buildNumber})
                  </p>
                  <p>
                    <strong>Release ID:</strong> {snapshot.publishedSoftwareUpdate.releaseId}
                  </p>
                  <p>
                    <strong>Title:</strong> {snapshot.publishedSoftwareUpdate.title}
                  </p>
                  <p className="lc-subtitle">{snapshot.publishedSoftwareUpdate.releaseNotes}</p>
                  <div className="lc-row">
                    <button
                      type="button"
                      className="lc-btn lc-btn-danger"
                      onClick={() =>
                        void runAction(async () => {
                          await api.clearSoftwareUpdate();
                          setNotice('Cleared active phone software update rollout.');
                        })
                      }
                    >
                      Clear Rollout
                    </button>
                  </div>
                </>
              ) : (
                <p className="lc-subtitle">
                  No update pushed to paired phones yet. Devices are running baseline iOS 27.
                </p>
              )}
            </div>
          </div>

          <div className="lc-card">
            <h2>Compose / Push Custom Update to Phones</h2>
            <div className="lc-form-grid">
              <div className="lc-field">
                <label htmlFor="upd-version">Version</label>
                <input
                  id="upd-version"
                  className="lc-input"
                  value={updVersion}
                  onChange={(e) => setUpdVersion(e.target.value)}
                />
              </div>
              <div className="lc-field">
                <label htmlFor="upd-build">Build Number</label>
                <input
                  id="upd-build"
                  className="lc-input"
                  value={updBuild}
                  onChange={(e) => setUpdBuild(e.target.value)}
                />
              </div>
              <div className="lc-field">
                <label htmlFor="upd-title">Update Title</label>
                <input
                  id="upd-title"
                  className="lc-input"
                  value={updTitle}
                  onChange={(e) => setUpdTitle(e.target.value)}
                />
              </div>
              <div className="lc-field">
                <label htmlFor="upd-bundle-url">OTA Bundle HTTPS URL (Optional)</label>
                <input
                  id="upd-bundle-url"
                  className="lc-input"
                  placeholder="https://..."
                  value={updBundleUrl}
                  onChange={(e) => setUpdBundleUrl(e.target.value)}
                />
              </div>
            </div>
            <div className="lc-field">
              <label htmlFor="upd-notes">Release Notes</label>
              <input
                id="upd-notes"
                className="lc-input"
                value={updNotes}
                onChange={(e) => setUpdNotes(e.target.value)}
              />
            </div>
            <div className="lc-row">
              <button
                type="button"
                className="lc-btn"
                disabled={!updVersion.trim() || !updBuild.trim() || !updTitle.trim()}
                onClick={() =>
                  void runAction(async () => {
                    const releaseId = `${updVersion
                      .trim()
                      .toLowerCase()
                      .replace(/[^a-z0-9.]+/g, '-')
                      .replace(/^-|-$/g, '')}-${updBuild.trim().toLowerCase()}`;
                    const approved = await api.approveSoftwareUpdate({
                      releaseId,
                      version: updVersion.trim(),
                      buildNumber: updBuild.trim(),
                      title: updTitle.trim(),
                      releaseNotes: updNotes.trim(),
                      bundleUrl: updBundleUrl.trim() ? updBundleUrl.trim() : null,
                    });
                    setNotice(`Pushed ${approved.version} (${approved.buildNumber}) to paired phones.`);
                  })
                }
              >
                Push Update to Phones
              </button>
            </div>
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
