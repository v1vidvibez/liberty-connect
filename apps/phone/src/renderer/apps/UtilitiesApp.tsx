import { useState } from 'react';
import {
  LcBadge,
  LcButton,
  LcCard,
  LcEmptyState,
  LcIcon,
  PROCEDURAL_WALLPAPERS,
  type LcTextScale,
  type LcThemeMode,
} from '@liberty-connect/ui-kit';
import type { PhoneAppId, PhoneBridgeApi, PhoneSnapshotView } from '../types.js';
import { evaluateExpression } from '../utils/calculator.js';

export function UtilitiesApp({
  appId,
  api,
  snapshot,
  onUpdate,
}: {
  appId: PhoneAppId;
  api: PhoneBridgeApi;
  snapshot: PhoneSnapshotView;
  onUpdate: (next: PhoneSnapshotView) => void;
}) {
  // Contacts state
  const [cName, setCName] = useState('');
  const [cUser, setCUser] = useState('');
  const [cSearch, setCSearch] = useState('');

  // Notes state
  const [nTitle, setNTitle] = useState('');
  const [nBody, setNBody] = useState('');

  // Calendar state
  const [calTitle, setCalTitle] = useState('');
  const [calDate, setCalDate] = useState('2026-12-18');

  // Reminders state
  const [remTitle, setRemTitle] = useState('');

  // Calculator state
  const [calcExpr, setCalcExpr] = useState('');
  const [calcOut, setCalcOut] = useState('0');
  const [calcErr, setCalcErr] = useState<string | null>(null);

  // Wallet state
  const [txTo, setTxTo] = useState('');
  const [txAmt, setTxAmt] = useState('50');
  const [txMemo, setTxMemo] = useState('RP Payment');

  // Backup state
  const [backupJson, setBackupJson] = useState('');

  // Pairing / Connection state
  const [pairUid, setPairUid] = useState('phone-user-1');
  const [pairUser, setPairUser] = useState(snapshot.username);
  const [pairToken, setPairToken] = useState('');
  const [fbUrl, setFbUrl] = useState('');
  const [fbApiKey, setFbApiKey] = useState('');
  const [fbProjectId, setFbProjectId] = useState('');
  const [fbAuthDomain, setFbAuthDomain] = useState('');
  const [fbAppId, setFbAppId] = useState('');

  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  if (appId === 'contacts') {
    const filtered = snapshot.contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(cSearch.toLowerCase()) ||
        c.username.toLowerCase().includes(cSearch.toLowerCase()),
    );
    return (
      <div className="lc-stack">
        <LcCard className="lc-stack">
          <input
            aria-label="Search contacts"
            className="lc-input"
            placeholder="Search contacts..."
            value={cSearch}
            onChange={(e) => setCSearch(e.target.value)}
          />
          <div className="lc-row">
            <input
              aria-label="Contact display name"
              className="lc-input"
              placeholder="Name"
              value={cName}
              onChange={(e) => setCName(e.target.value)}
            />
            <input
              aria-label="Contact Roblox username"
              className="lc-input"
              placeholder="Roblox username"
              value={cUser}
              onChange={(e) => setCUser(e.target.value)}
            />
            <LcButton
              onClick={async () => {
                if (!cName.trim() || !cUser.trim()) return;
                onUpdate(
                  await api.upsertContact({
                    name: cName,
                    username: cUser,
                    roleLabel: 'Peer',
                    phoneTag: '',
                    notes: '',
                  }),
                );
                setCName('');
                setCUser('');
              }}
            >
              Add Contact
            </LcButton>
          </div>
        </LcCard>
        {filtered.length === 0 ? (
          <LcEmptyState title="No contacts saved" />
        ) : (
          filtered.map((c) => (
            <LcCard key={c.id} className="lc-row">
              <strong>{c.name}</strong>
              <span className="lc-muted">@{c.username}</span>
              <LcBadge>{c.roleLabel}</LcBadge>
              <LcButton
                variant="danger"
                onClick={async () => onUpdate(await api.deleteContact(c.id))}
              >
                Delete
              </LcButton>
            </LcCard>
          ))
        )}
      </div>
    );
  }

  if (appId === 'notes') {
    return (
      <div className="lc-stack">
        <LcCard className="lc-stack">
          <input
            aria-label="Note title"
            className="lc-input"
            placeholder="Note title..."
            value={nTitle}
            onChange={(e) => setNTitle(e.target.value)}
          />
          <textarea
            aria-label="Note body"
            className="lc-textarea"
            placeholder="Write note..."
            value={nBody}
            onChange={(e) => setNBody(e.target.value)}
          />
          <LcButton
            onClick={async () => {
              if (!nTitle.trim()) return;
              onUpdate(await api.upsertNote({ title: nTitle, body: nBody }));
              setNTitle('');
              setNBody('');
            }}
          >
            Save Note
          </LcButton>
        </LcCard>
        {snapshot.notes.map((n) => (
          <LcCard key={n.id} className="lc-stack">
            <div className="lc-row">
              <strong>{n.title}</strong>
              <LcButton
                variant="danger"
                onClick={async () => onUpdate(await api.deleteNote(n.id))}
              >
                Delete
              </LcButton>
            </div>
            <p>{n.body}</p>
          </LcCard>
        ))}
      </div>
    );
  }

  if (appId === 'calendar') {
    return (
      <div className="lc-stack">
        <LcCard className="lc-stack">
          <input
            aria-label="Event title"
            className="lc-input"
            placeholder="Event title..."
            value={calTitle}
            onChange={(e) => setCalTitle(e.target.value)}
          />
          <input
            aria-label="Event date"
            type="date"
            className="lc-input"
            value={calDate}
            onChange={(e) => setCalDate(e.target.value)}
          />
          <LcButton
            onClick={async () => {
              if (!calTitle.trim()) return;
              onUpdate(await api.addCalendarEvent({ title: calTitle, dateIso: calDate, notes: '' }));
              setCalTitle('');
            }}
          >
            Add Event
          </LcButton>
        </LcCard>
        {snapshot.calendarEvents.map((ev) => (
          <LcCard key={ev.id} className="lc-row">
            <strong>{ev.title}</strong>
            <LcBadge>{ev.dateIso}</LcBadge>
            <LcButton
              variant="danger"
              onClick={async () => onUpdate(await api.deleteCalendarEvent(ev.id))}
            >
              Delete
            </LcButton>
          </LcCard>
        ))}
      </div>
    );
  }

  if (appId === 'reminders') {
    return (
      <div className="lc-stack">
        <LcCard className="lc-row">
          <input
            aria-label="Reminder title"
            className="lc-input"
            placeholder="New reminder..."
            value={remTitle}
            onChange={(e) => setRemTitle(e.target.value)}
          />
          <LcButton
            onClick={async () => {
              if (!remTitle.trim()) return;
              onUpdate(await api.addReminder({ title: remTitle, dueAt: Date.now() + 3_600_000 }));
              setRemTitle('');
            }}
          >
            Add Reminder
          </LcButton>
        </LcCard>
        {snapshot.reminders.map((r) => (
          <LcCard key={r.id} className="lc-row">
            <input
              type="checkbox"
              checked={r.completed}
              onChange={async () => onUpdate(await api.toggleReminder(r.id))}
            />
            <span>{r.title}</span>
            <LcButton
              variant="danger"
              onClick={async () => onUpdate(await api.deleteReminder(r.id))}
            >
              Delete
            </LcButton>
          </LcCard>
        ))}
      </div>
    );
  }

  if (appId === 'calculator') {
    const runCalc = (expr: string) => {
      const res = evaluateExpression(expr);
      if (res.ok) {
        setCalcOut(res.formatted);
        setCalcErr(null);
      } else {
        setCalcErr(res.error);
      }
    };
    const keys = ['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '(', ')', '+', '^', 'C', '='];
    return (
      <LcCard className="lc-stack">
        <div className="lc-calc-display" data-testid="calc-result">
          {calcOut}
        </div>
        {calcErr && <div className="lc-error-banner">{calcErr}</div>}
        <input
          aria-label="Calculator expression"
          className="lc-input"
          placeholder="e.g. (12+8)*3"
          value={calcExpr}
          onChange={(e) => setCalcExpr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') runCalc(calcExpr);
          }}
        />
        <div className="lc-calc-grid">
          {keys.map((k) => (
            <LcButton
              key={k}
              variant={k === '=' ? 'primary' : 'secondary'}
              onClick={() => {
                if (k === 'C') {
                  setCalcExpr('');
                  setCalcOut('0');
                  setCalcErr(null);
                } else if (k === '=') {
                  runCalc(calcExpr);
                } else {
                  setCalcExpr((prev) => prev + k);
                }
              }}
            >
              {k}
            </LcButton>
          ))}
        </div>
      </LcCard>
    );
  }

  if (appId === 'wallet') {
    return (
      <div className="lc-stack">
        <div className="lc-warn-banner" role="note">
          Companion Roleplay Points — not Roblox Robux or real currency.
        </div>
        <LcCard className="lc-stack">
          <strong>Current Balance: {snapshot.walletBalance} RP</strong>
          {errMsg && <div className="lc-error-banner">{errMsg}</div>}
          <div className="lc-row">
            <input
              aria-label="Transfer recipient UID"
              className="lc-input"
              placeholder="Recipient UID..."
              value={txTo}
              onChange={(e) => setTxTo(e.target.value)}
            />
            <input
              aria-label="Transfer amount"
              type="number"
              className="lc-input"
              value={txAmt}
              onChange={(e) => setTxAmt(e.target.value)}
            />
            <input
              aria-label="Transfer memo"
              className="lc-input"
              value={txMemo}
              onChange={(e) => setTxMemo(e.target.value)}
            />
            <LcButton
              onClick={async () => {
                setErrMsg(null);
                try {
                  onUpdate(
                    await api.transferPoints({
                      toUid: txTo,
                      amount: Number(txAmt),
                      memo: txMemo,
                    }),
                  );
                } catch (err) {
                  setErrMsg(err instanceof Error ? err.message : 'Transfer failed.');
                }
              }}
            >
              Send RP
            </LcButton>
          </div>
        </LcCard>
        {snapshot.walletLedger.map((tx) => (
          <LcCard key={tx.txId} className="lc-row">
            <LcBadge>{tx.kind}</LcBadge>
            <span>
              {tx.fromUid} → {tx.toUid}: <strong>{tx.amount} RP</strong>
            </span>
          </LcCard>
        ))}
      </div>
    );
  }

  if (appId === 'settings') {
    return (
      <LcCard className="lc-stack">
        <div className="lc-form-field">
          <label htmlFor="set-theme">Theme</label>
          <select
            id="set-theme"
            className="lc-select"
            value={snapshot.preferences.theme}
            onChange={async (e) =>
              onUpdate(await api.updatePreferences({ theme: e.target.value as LcThemeMode }))
            }
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </div>
        <div className="lc-form-field">
          <label htmlFor="set-scale">Text Scale</label>
          <select
            id="set-scale"
            className="lc-select"
            value={snapshot.preferences.textScale}
            onChange={async (e) =>
              onUpdate(await api.updatePreferences({ textScale: e.target.value as LcTextScale }))
            }
          >
            <option value="small">Small</option>
            <option value="default">Default</option>
            <option value="large">Large</option>
            <option value="xl">Extra Large</option>
          </select>
        </div>
        <div className="lc-form-field">
          <label htmlFor="set-wall">Procedural Wallpaper</label>
          <select
            id="set-wall"
            className="lc-select"
            value={snapshot.preferences.wallpaperId}
            onChange={async (e) =>
              onUpdate(await api.updatePreferences({ wallpaperId: e.target.value }))
            }
          >
            {PROCEDURAL_WALLPAPERS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className="lc-row">
          <LcButton
            variant="secondary"
            onClick={async () =>
              onUpdate(await api.updatePreferences({ focusMode: !snapshot.preferences.focusMode }))
            }
          >
            Focus Mode: {snapshot.preferences.focusMode ? 'On' : 'Off'}
          </LcButton>
          <LcButton
            variant="secondary"
            onClick={async () =>
              onUpdate(await api.updatePreferences({ silentMode: !snapshot.preferences.silentMode }))
            }
          >
            Silent Mode: {snapshot.preferences.silentMode ? 'On' : 'Off'}
          </LcButton>
        </div>
      </LcCard>
    );
  }

  if (appId === 'connection') {
    return (
      <LcCard className="lc-stack">
        <div className="lc-row">
          <LcBadge tone={snapshot.firebaseConnected ? 'ok' : 'warn'}>
            {snapshot.firebaseConnected ? 'Firebase Connected' : 'Standalone Local Mode'}
          </LcBadge>
          <LcBadge>{snapshot.hostStatus.bannerText}</LcBadge>
          <LcBadge>
            Secrets: {snapshot.vaultStatus.persistenceMode === 'dpapi' ? 'DPAPI safeStorage' : 'Memory-Only'}
          </LcBadge>
        </div>
        {errMsg && <div className="lc-error-banner">{errMsg}</div>}
        {okMsg && <LcBadge tone="ok">{okMsg}</LcBadge>}
        <input className="lc-input" placeholder="UID" value={pairUid} onChange={(e) => setPairUid(e.target.value)} />
        <input className="lc-input" placeholder="Roblox Username" value={pairUser} onChange={(e) => setPairUser(e.target.value)} />
        <input className="lc-input" type="password" placeholder="Pairing Token" value={pairToken} onChange={(e) => setPairToken(e.target.value)} />
        <input className="lc-input" placeholder="Firebase RTDB URL" value={fbUrl} onChange={(e) => setFbUrl(e.target.value)} />
        <input className="lc-input" placeholder="Firebase API Key" value={fbApiKey} onChange={(e) => setFbApiKey(e.target.value)} />
        <input className="lc-input" placeholder="Auth Domain" value={fbAuthDomain} onChange={(e) => setFbAuthDomain(e.target.value)} />
        <input className="lc-input" placeholder="Project ID" value={fbProjectId} onChange={(e) => setFbProjectId(e.target.value)} />
        <input className="lc-input" placeholder="App ID" value={fbAppId} onChange={(e) => setFbAppId(e.target.value)} />
        <LcButton
          onClick={async () => {
            setErrMsg(null);
            try {
              const next = await api.savePairing({
                uid: pairUid,
                username: pairUser,
                pairingToken: pairToken,
                firebaseConfig: {
                  apiKey: fbApiKey,
                  authDomain: fbAuthDomain,
                  databaseURL: fbUrl,
                  projectId: fbProjectId,
                  appId: fbAppId,
                },
              });
              setOkMsg('Pairing saved securely via safeStorage.');
              onUpdate(next);
            } catch (err) {
              setErrMsg(err instanceof Error ? err.message : 'Invalid pairing fields.');
            }
          }}
        >
          Save Pairing Credentials
        </LcButton>
      </LcCard>
    );
  }

  if (appId === 'notifications') {
    return (
      <div className="lc-stack">
        <LcButton
          variant="secondary"
          onClick={async () => onUpdate(await api.markAllNotificationsRead())}
        >
          Mark All Read
        </LcButton>
        {snapshot.notifications.length === 0 ? (
          <LcEmptyState title="No notifications" />
        ) : (
          snapshot.notifications.map((n) => (
            <LcCard key={n.id}>
              <strong>{n.title}</strong>
              <p className="lc-muted">{n.body}</p>
            </LcCard>
          ))
        )}
      </div>
    );
  }

  if (appId === 'backup') {
    return (
      <LcCard className="lc-stack">
        <p className="lc-muted">
          Safe Backup exports only UI preferences, Contacts, Notes, Calendar, Reminders, and local
          media index. PIN hashes, pairing tokens, and Host credentials are strictly excluded.
        </p>
        {errMsg && <div className="lc-error-banner">{errMsg}</div>}
        {okMsg && <LcBadge tone="ok">{okMsg}</LcBadge>}
        <div className="lc-row">
          <LcButton
            onClick={async () => {
              const json = await api.exportBackup();
              setBackupJson(json);
              setOkMsg('Generated safe backup JSON.');
            }}
          >
            <LcIcon name="download" size={16} />
            Export Safe Backup
          </LcButton>
          <LcButton
            variant="secondary"
            disabled={!backupJson.trim()}
            onClick={async () => {
              setErrMsg(null);
              try {
                onUpdate(await api.importBackup(backupJson));
                setOkMsg('Restored safe backup.');
              } catch (err) {
                setErrMsg(err instanceof Error ? err.message : 'Backup restore failed.');
              }
            }}
          >
            <LcIcon name="upload" size={16} />
            Import Backup JSON
          </LcButton>
        </div>
        <textarea
          aria-label="Safe backup JSON"
          className="lc-textarea"
          value={backupJson}
          onChange={(e) => setBackupJson(e.target.value)}
        />
      </LcCard>
    );
  }

  return (
    <LcCard className="lc-stack">
      <strong>Liberty Connect Phone</strong>
      <p>
        Original Windows companion client for ER:LC private servers. Zero Host API keys or Host
        server code are present in this binary.
      </p>
      <p className="lc-muted">
        Notices: Companion Calls are signaling only; Private 911 is roleplay-only; Wallet points
        are fictional RP points; Screen PIN is a local screen lock only.
      </p>
    </LcCard>
  );
}
