import { getActivePhoneApi, refreshPhoneSnapshot, runPhoneAction, usePhoneSnapshot } from '../../../lc/bridgeStore.ts'
import type { SettingsHost } from '@duo/sdk'
import { Button, TextField, Toggle } from '@duo/uikit'
import { typography } from '@duo/uikit/styles.ts'
import { app, colors, space } from '@duo/uikit/tokens.stylex.ts'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { Glyph, Head, Hero, Link, Note, Row, Section } from './parts.tsx'
import { styles } from './styles.ts'

export function ServerPage({ host }: { host: SettingsHost }) {
  const snap = usePhoneSnapshot()
  const [username, setUsername] = useState(snap.username || '')
  const [serverCode, setServerCode] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [pinMsg, setPinMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const handleJoin = async () => {
    setBusy(true)
    setStatusMsg('')
    try {
      const next = await runPhoneAction((api) =>
        api.joinServer({
          username: username.trim() || snap.username || 'Player',
          serverCode: serverCode.trim(),
          inviteCode: inviteCode.trim()
        })
      )
      setStatusMsg(next.hostStatus.bannerText || 'Join request processed.')
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleSetPin = async () => {
    setPinMsg('')
    if (!/^\d{4,8}$/.test(pin)) {
      setPinMsg('PIN must be 4–8 digits.')
      return
    }
    if (pin !== confirmPin) {
      setPinMsg('PIN entries do not match.')
      return
    }
    setBusy(true)
    try {
      await runPhoneAction((api) =>
        api.completeOnboarding({
          theme: snap.preferences.theme,
          textScale: snap.preferences.textScale,
          pin,
          username: snap.username || username.trim() || 'Player'
        })
      )
      setPin('')
      setConfirmPin('')
      setPinMsg('PIN updated.')
    } catch (err) {
      setPinMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleLockNow = async () => {
    await runPhoneAction((api) => api.lock())
    host.lockDevice?.()
  }

  return (
    <>
      <Hero name="antenna" bg={colors.green} title="Server & Pairing">
        Pair with your Liberty Connect Host, manage encrypted backups, and configure PIN lock security.
      </Hero>

      <Head>Connection Status</Head>
      <Section>
        <Row
          icon={<Glyph name="wifi" bg={snap.firebaseConnected ? colors.green : colors.orange} />}
          label="Host Status"
          detail={snap.hostStatus.status}
        />
        <Row label="Player" detail={`${snap.username} (${snap.role})`} />
        <Row label="Vault" detail={snap.vaultStatus.persistenceMode} />
      </Section>
      <Note>{snap.hostStatus.bannerText}</Note>

      <Head>Join Server</Head>
      <Section>
        <div {...stylex.props(localStyles.form)}>
          <label {...stylex.props(localStyles.field)}>
            <span {...stylex.props(typography.caption1, localStyles.label)}>Roblox Username</span>
            <TextField
              aria-label="Roblox Username"
              placeholder="Player1"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label {...stylex.props(localStyles.field)}>
            <span {...stylex.props(typography.caption1, localStyles.label)}>Server Code</span>
            <TextField
              aria-label="Server Code"
              placeholder="server-code"
              value={serverCode}
              onChange={(e) => setServerCode(e.target.value)}
            />
          </label>
          <label {...stylex.props(localStyles.field)}>
            <span {...stylex.props(typography.caption1, localStyles.label)}>Invite Code</span>
            <TextField
              aria-label="Invite Code"
              placeholder="invite-code"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
            />
          </label>
          <Button variant="filled" disabled={busy} onClick={() => void handleJoin()}>
            {busy ? 'Joining…' : 'Join Server'}
          </Button>
          {statusMsg && <div {...stylex.props(typography.footnote, localStyles.status)}>{statusMsg}</div>}
        </div>
      </Section>

      <Section>
        <Link
          title="Manual Pairing"
          icon={<Glyph name="lock" bg={colors.blue} />}
          label="Advanced Pairing"
          detail={snap.vaultStatus.hasPairingCredentials ? 'Paired' : 'Unpaired'}
          page={() => <ManualPairingPage />}
        />
        <Link
          title="Backup & Restore"
          icon={<Glyph name="folder" bg={colors.indigo} />}
          label="Encrypted Backup"
          page={() => <BackupPage />}
        />
      </Section>

      <Head>Security & Capture</Head>
      <Section>
        <Row label="Local PIN" detail={snap.hasPin ? 'Enabled' : 'Not Set'} />
        <Row label="Screen Capture Consent">
          <Toggle
            aria-label="Screen Capture Consent"
            checked={snap.captureConsentGranted}
            onChange={() =>
              void getActivePhoneApi()
                ?.setCaptureConsent(!snap.captureConsentGranted)
                .then(() => refreshPhoneSnapshot())
            }
            xstyle={styles.sw}
          />
        </Row>
        <div {...stylex.props(localStyles.form)}>
          <label {...stylex.props(localStyles.field)}>
            <span {...stylex.props(typography.caption1, localStyles.label)}>Local PIN (4–8 digits)</span>
            <TextField
              aria-label="Local PIN (4–8 digits)"
              type="password"
              inputMode="numeric"
              placeholder="1234"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </label>
          <label {...stylex.props(localStyles.field)}>
            <span {...stylex.props(typography.caption1, localStyles.label)}>Confirm PIN</span>
            <TextField
              aria-label="Confirm PIN"
              type="password"
              inputMode="numeric"
              placeholder="1234"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
            />
          </label>
          <div {...stylex.props(localStyles.btnRow)}>
            <Button variant="filled" disabled={busy} onClick={() => void handleSetPin()}>
              Save PIN
            </Button>
            <Button data-testid="lock-phone-btn" onClick={() => void handleLockNow()}>
              Lock Phone
            </Button>
          </div>
          {pinMsg && <div {...stylex.props(typography.footnote, localStyles.status)}>{pinMsg}</div>}
        </div>
      </Section>
      <Note>Screen lock only — does not provide full-disk encryption.</Note>
    </>
  )
}

function ManualPairingPage() {
  const snap = usePhoneSnapshot()
  const [uid, setUid] = useState('')
  const [username, setUsername] = useState(snap.username || '')
  const [pairingToken, setPairingToken] = useState('')
  const [firebaseJson, setFirebaseJson] = useState('{}')
  const [msg, setMsg] = useState('')

  const save = async () => {
    setMsg('')
    try {
      const cfg = JSON.parse(firebaseJson || '{}') as Record<string, string>
      await runPhoneAction((api) =>
        api.savePairing({
          uid: uid.trim(),
          username: username.trim() || 'Player',
          pairingToken: pairingToken.trim(),
          firebaseConfig: {
            apiKey: cfg.apiKey ?? '',
            authDomain: cfg.authDomain ?? '',
            databaseURL: cfg.databaseURL ?? '',
            projectId: cfg.projectId ?? '',
            appId: cfg.appId ?? ''
          }
        })
      )
      setMsg('Pairing credentials saved.')
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <>
      <Section>
        <div {...stylex.props(localStyles.form)}>
          <TextField aria-label="Player UID" placeholder="UID" value={uid} onChange={(e) => setUid(e.target.value)} />
          <TextField
            aria-label="Pairing Username"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <TextField
            aria-label="Pairing Token"
            placeholder="Pairing token"
            value={pairingToken}
            onChange={(e) => setPairingToken(e.target.value)}
          />
          <TextField
            multiline
            aria-label="Firebase Config JSON"
            placeholder='{"apiKey":"...","databaseURL":"..."}'
            value={firebaseJson}
            onChange={(e) => setFirebaseJson(e.target.value)}
          />
          <Button variant="filled" onClick={() => void save()}>
            Save Pairing
          </Button>
          {msg && <div {...stylex.props(typography.footnote, localStyles.status)}>{msg}</div>}
        </div>
      </Section>
    </>
  )
}

function BackupPage() {
  const [backupJson, setBackupJson] = useState('')
  const [msg, setMsg] = useState('')

  const exportNow = async () => {
    const api = getActivePhoneApi()
    if (!api) return
    const text = await api.exportBackup()
    setBackupJson(text)
    setMsg('Backup exported below.')
  }

  const importNow = async () => {
    setMsg('')
    try {
      await runPhoneAction((api) => api.importBackup(backupJson))
      setMsg('Backup restored.')
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <>
      <Section>
        <div {...stylex.props(localStyles.form)}>
          <div {...stylex.props(localStyles.btnRow)}>
            <Button variant="filled" onClick={() => void exportNow()}>
              Export Backup
            </Button>
            <Button onClick={() => void importNow()}>Import Backup</Button>
          </div>
          <TextField
            multiline
            aria-label="Backup JSON"
            placeholder="Paste exported JSON backup to restore..."
            value={backupJson}
            onChange={(e) => setBackupJson(e.target.value)}
          />
          {msg && <div {...stylex.props(typography.footnote, localStyles.status)}>{msg}</div>}
        </div>
      </Section>
      <Note>Backups exclude raw pairing secrets by default unless encrypted.</Note>
    </>
  )
}

const localStyles = stylex.create({
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: space.sm,
    paddingTop: space.md,
    paddingRight: space.lg,
    paddingBottom: space.md,
    paddingLeft: space.lg
  },
  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4
  },
  label: {
    color: app.label2
  },
  btnRow: {
    display: 'flex',
    gap: space.sm,
    alignItems: 'center'
  },
  status: {
    color: app.label2
  }
})
