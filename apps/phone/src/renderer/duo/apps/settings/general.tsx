// Settings › General, and the panes under it: About, Storage and Reset.

import {
  getActivePhoneApi,
  setPhoneSnapshot,
  usePhoneSnapshot
} from '../../../lc/bridgeStore.ts'
import type { Os, SettingsHost } from '@duo/sdk'
import { HOST_SDK } from '@duo/sdk/compat.ts'
import type { Store } from '@duo/sdk/store.ts'
import { Button } from '@duo/uikit'
import { shared, typography } from '@duo/uikit/styles.ts'
import { Sym } from '@duo/uikit/sym.tsx'
import { colors } from '@duo/uikit/tokens.stylex.ts'
import * as stylex from '@stylexjs/stylex'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { emptyStore, Glyph, Head, Hero, Link, Note, noStore, Row, Section, size } from './parts.tsx'
import { styles } from './styles.ts'

export const SOFTWARE = 'iOS 27'
const MODEL = 'iPhone Duo'
/** One colour per app in the storage bar, reused round the list. */
const SEGMENTS = [colors.blue, colors.green, colors.orange, colors.purple, colors.teal, colors.pink]

export function GeneralPage({ os, host }: { os: Os; host: SettingsHost }) {
  const snap = usePhoneSnapshot()
  return (
    <>
      <Hero name="gear" bg={colors.grey} title="General">
        Manage your overall setup and preferences for this device, such as what it is running, how much room it has left,
        and what it takes to put it back the way it started.
      </Hero>
      <Section>
        <Link
          title="About"
          icon={<Glyph name="iphone" bg={colors.grey} />}
          label="About"
          page={() => <AboutPage os={os} />}
        />
        <Link
          title="Software Update"
          icon={<Glyph name="reload" bg={colors.grey} />}
          label="Software Update"
          detail={
            snap.softwareUpdate.updateAvailable ? (
              <span data-testid="software-update-badge" {...stylex.props(styles.updateBadge)}>
                1
              </span>
            ) : undefined
          }
          page={() => <SoftwareUpdatePage />}
        />
        <Link
          title="Device Storage"
          icon={<Glyph name="folder" bg={colors.grey} />}
          label="Device Storage"
          page={() => <StoragePage store={os.store} />}
        />
      </Section>
      <Section>
        <Link
          title="Transfer or Reset iPhone"
          icon={<Glyph name="undo" bg={colors.grey} />}
          label="Transfer or Reset iPhone"
          page={() => <ResetPage host={host} />}
        />
      </Section>
      <Note>
        Transfer or Reset holds the only destructive action on this device. Everything it clears lives in this browser;
        nothing is sent anywhere.
      </Note>
    </>
  )
}

function AboutPage({ os }: { os: Os }) {
  const snap = usePhoneSnapshot()
  const rows = useSyncExternalStore(
    os.store?.subscribe ?? noStore,
    os.store?.snapshot ?? emptyStore,
    os.store?.snapshot ?? emptyStore
  ).rows
  const installed = rows.filter((row) => row.installed)
  const estimate = useEstimate()
  return (
    <>
      <Section>
        <Row label="Name" detail={MODEL} />
        <Row label="Version" detail={snap.softwareUpdate.installedVersion || SOFTWARE} />
        <Row label="Build" detail={snap.softwareUpdate.installedBuild || '27A100'} />
        <Row label="Model Name" detail={MODEL} />
        <Row label="Platform SDK" detail={HOST_SDK} />
      </Section>
      <Section>
        <Row label="Apps" detail={String(installed.length)} />
        <Row label="Used" detail={estimate ? size(estimate.usage) : 'Measuring…'} />
        <Row label="Available" detail={estimate ? size(estimate.free) : 'Measuring…'} />
      </Section>
      <Note>
        Liberty Connect companion phone. Server pairing, backups, and security options are in Server &amp; Pairing.
      </Note>
    </>
  )
}

function SoftwareUpdatePage() {
  const snap = usePhoneSnapshot()
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [stageText, setStageText] = useState('')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')

  const upd = snap.softwareUpdate
  const available = upd.availableUpdate

  const handleCheck = async () => {
    setChecking(true)
    setError('')
    try {
      const api = getActivePhoneApi()
      if (api) {
        const next = await api.checkSoftwareUpdate()
        setPhoneSnapshot(next)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check for updates.')
    } finally {
      setChecking(false)
    }
  }

  const handleInstall = async () => {
    const api = getActivePhoneApi()
    if (!api) return
    setInstalling(true)
    setError('')
    try {
      setStageText('Downloading Update…')
      setProgress(25)
      await new Promise((r) => setTimeout(r, 220))
      setStageText('Preparing Update…')
      setProgress(55)
      await new Promise((r) => setTimeout(r, 220))
      setStageText('Verifying & Installing…')
      setProgress(85)
      const res = await api.installSoftwareUpdate()
      setProgress(100)
      setPhoneSnapshot(res.snapshot)
      if (res.requiresReload) {
        setStageText('Restarting Phone…')
        await new Promise((r) => setTimeout(r, 250))
        window.location.reload()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Software update installation failed.')
    } finally {
      setInstalling(false)
    }
  }

  return (
    <>
      {upd.updateAvailable && available ? (
        <Section>
          <div data-testid="software-update-available" {...stylex.props(styles.updateCard)}>
            <div {...stylex.props(styles.updateHeader)}>
              <span {...stylex.props(styles.heroIcon, styles.tint(colors.blue))}>
                <Sym name="reload" size={28} />
              </span>
              <div {...stylex.props(styles.updateMeta)}>
                <div {...stylex.props(typography.title3)}>{available.version}</div>
                <div {...stylex.props(typography.footnote, styles.updateSub)}>
                  {available.title} · {available.sizeLabel}
                </div>
                <div {...stylex.props(typography.caption1, styles.updateSub)}>
                  Build {available.buildNumber} · Approved by Host
                </div>
              </div>
            </div>
            {available.releaseNotes && (
              <div {...stylex.props(typography.body)}>{available.releaseNotes}</div>
            )}
            {installing ? (
              <div>
                <div {...stylex.props(typography.footnote, styles.updateSub)}>{stageText}</div>
                <div {...stylex.props(styles.updateProgressTrack)}>
                  <div {...stylex.props(styles.updateProgressFill(progress))} />
                </div>
              </div>
            ) : (
              <Button
                variant="filled"
                data-testid="install-update-btn"
                onClick={() => void handleInstall()}
              >
                Update Now
              </Button>
            )}
          </div>
        </Section>
      ) : (
        <Section>
          <div data-testid="software-update-uptodate" {...stylex.props(styles.updateStatusCenter)}>
            <span {...stylex.props(styles.heroIcon, styles.tint(colors.green))}>
              <Sym name="check" size={28} />
            </span>
            <div {...stylex.props(typography.title3)}>{upd.installedVersion || SOFTWARE}</div>
            <div {...stylex.props(typography.body, styles.updateSub)}>iOS is up to date</div>
            <div {...stylex.props(typography.caption1, styles.updateSub)}>
              Build {upd.installedBuild || '27A100'}
              {upd.lastCheckedAt
                ? ` · Last checked ${new Date(upd.lastCheckedAt).toLocaleTimeString()}`
                : ''}
            </div>
          </div>
        </Section>
      )}

      <Section>
        <button
          type="button"
          data-testid="check-updates-btn"
          {...stylex.props(shared.row, styles.row, styles.action, styles.centred, checking && styles.busy)}
          disabled={checking || installing}
          onClick={() => void handleCheck()}
        >
          {checking ? 'Checking for Updates…' : 'Check for Updates'}
        </button>
      </Section>

      {error && <Note>{error}</Note>}

      {upd.history.length > 0 && (
        <>
          <Head>Update History</Head>
          <Section>
            {upd.history.map((item) => (
              <Row
                key={item.releaseId}
                label={item.version}
                subtitle={`Build ${item.buildNumber}`}
                detail={new Date(item.installedAt).toLocaleDateString()}
              />
            ))}
          </Section>
        </>
      )}

      <Note>
        Updates published by the developer are sent to your Host first. Once your Host approves an
        update, it appears here so you can install it directly without re-downloading an installer.
      </Note>
    </>
  )
}

function StoragePage({ store }: { store?: Store }) {
  const rows = useSyncExternalStore(
    store?.subscribe ?? noStore,
    store?.snapshot ?? emptyStore,
    store?.snapshot ?? emptyStore
  )
    .rows.filter((row) => row.installed && row.bytes)
    .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
  const estimate = useEstimate()
  const apps = rows.reduce((n, row) => n + (row.bytes ?? 0), 0)
  // The bar divides what is used, not the quota: a browser hands out gigabytes
  // and a release is tens of kilobytes, so against the quota every app is one
  // invisible sliver. Against the usage the split is the information.
  const used = Math.max(estimate?.usage ?? 0, apps)
  const other = used - apps
  return (
    <>
      <div {...stylex.props(shared.grp, styles.card, styles.measure)}>
        <div {...stylex.props(typography.title1)}>{estimate ? size(estimate.usage) : '—'}</div>
        <div {...stylex.props(typography.body, styles.heroText)}>
          used of {estimate ? size(estimate.quota) : '—'} this browser allows
        </div>
        <div {...stylex.props(styles.bar)}>
          {used > 0 && (
            <>
              {rows.map((row, i) => (
                <span
                  key={row.id}
                  {...stylex.props(styles.seg(SEGMENTS[i % SEGMENTS.length]!, ((row.bytes ?? 0) / used) * 100))}
                />
              ))}
              <span {...stylex.props(styles.seg(colors.grey3, (other / used) * 100))} />
            </>
          )}
        </div>
        <div {...stylex.props(typography.caption1, styles.legend)}>
          {rows.map((row, i) => (
            <span key={row.id} {...stylex.props(styles.key)}>
              <span {...stylex.props(styles.dot, styles.tint(SEGMENTS[i % SEGMENTS.length]!))} />
              {row.name}
            </span>
          ))}
          <span {...stylex.props(styles.key)}>
            <span {...stylex.props(styles.dot, styles.tint(colors.grey3))} />
            Shell and app data · {size(other)}
          </span>
        </div>
      </div>
      <Head>Installed apps · {size(apps)}</Head>
      <Section>
        {rows.length ? (
          rows.map((row) => <Row key={row.id} label={row.name} subtitle={row.author} detail={size(row.bytes)} />)
        ) : (
          <Row label="No installed apps" />
        )}
      </Section>
      <Note>
        App sizes are the release bytes this device downloaded. The rest of the measured total is the shell’s own cache
        and the data each app has written since.
      </Note>
    </>
  )
}

function ResetPage({ host }: { host: SettingsHost }) {
  const [confirming, setConfirming] = useState(false)
  const [erasing, setErasing] = useState(false)
  const [error, setError] = useState('')
  return (
    <>
      <Section>
        <button
          type="button"
          {...stylex.props(shared.row, styles.row, styles.destructive, erasing && styles.busy)}
          onClick={() => setConfirming(true)}
          disabled={erasing || confirming}
        >
          <Sym name="trash" size={15} />
          Erase All Content and Settings
        </button>
      </Section>
      <Note>
        This removes every installed app and its data, the home screen you arranged, the wallpaper you chose and the
        notes, places and settings each app saved. The device restarts and reinstalls the apps it ships with, exactly as
        a first visit does.
      </Note>
      {confirming && (
        <>
          <Section>
            <button
              type="button"
              {...stylex.props(shared.row, styles.row, styles.destructive, erasing && styles.busy)}
              disabled={erasing}
              onClick={() => {
                setErasing(true)
                setError('')
                host.erase().catch((reason: unknown) => {
                  setErasing(false)
                  setError(String(reason))
                })
              }}
            >
              {erasing ? 'Erasing…' : `Erase ${MODEL}`}
            </button>
            <button
              type="button"
              {...stylex.props(shared.row, styles.row, styles.action, styles.centred)}
              disabled={erasing}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
          </Section>
          <Note>This cannot be undone. The page reloads as soon as the device is empty.</Note>
        </>
      )}
      {error && <Note>Erase failed: {error}</Note>}
    </>
  )
}

/** `navigator.storage.estimate()`, measured once per mount. Undefined until it answers. */
function useEstimate() {
  const [value, setValue] = useState<{ usage: number; quota: number; free: number }>()
  useEffect(() => {
    let live = true
    navigator.storage
      ?.estimate?.()
      .then(({ usage = 0, quota = 0 }) => {
        if (live) setValue({ usage, quota, free: Math.max(0, quota - usage) })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return value
}
