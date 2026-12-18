import { runPhoneAction, usePhoneSnapshot } from '../../../lc/bridgeStore.ts'
import { Button, Screen, Section, Segmented, Select, Text, TextField, Title } from '@duo/uikit'
import { dark } from '@duo/uikit/styles.ts'
import { Sym } from '@duo/uikit/sym.tsx'
import { app, colors, radius, space, typeScale } from '@duo/uikit/tokens.stylex.ts'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { styles } from './styles.ts'

export function DispatchScreen({ onClose }: { onClose: () => void }) {
  const snap = usePhoneSnapshot()
  const [targetService, setTargetService] = useState<'police' | 'fire_ems' | 'both'>('police')
  const [category, setCategory] = useState('Traffic')
  const [description, setDescription] = useState('')
  const [replyText, setReplyText] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submitIncident = async () => {
    setError('')
    const trimmed = description.trim()
    if (!trimmed) {
      setError('Enter a short description of the roleplay incident.')
      return
    }
    setBusy(true)
    try {
      await runPhoneAction((api) =>
        api.create911({
          targetService,
          category,
          description: trimmed
        })
      )
      setDescription('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const sendUpdate = async (incidentId: string) => {
    const body = (replyText[incidentId] ?? '').trim()
    if (!body) return
    await runPhoneAction((api) => api.add911Message({ incidentId, body }))
    setReplyText((prev) => ({ ...prev, [incidentId]: '' }))
  }

  return (
    <Screen xstyle={[dark, localStyles.sheet]}>
      <Title>
        911 Dispatch
        <Title as="span" variant="accessory">
          <button type="button" {...stylex.props(styles.plain)} onClick={onClose}>
            Done
          </button>
        </Title>
      </Title>
      <div {...stylex.props(localStyles.body)}>
        <div {...stylex.props(localStyles.banner)}>
          <Sym name="info" size={16} />
          <Text size="caption1">Private roleplay companion 911 — not a real-world emergency service.</Text>
        </div>

        <Section>
          <div {...stylex.props(localStyles.card)}>
            <Segmented
              value={targetService}
              onChange={setTargetService}
              options={['police', 'fire_ems', 'both'] as const}
            />
            <label {...stylex.props(localStyles.field)}>
              <Text size="caption1" color="secondary">
                Category
              </Text>
              <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
                {['Traffic', 'Medical', 'Fire', 'Pursuit', 'Disturbance', 'Assist'].map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </Select>
            </label>
            <label {...stylex.props(localStyles.field)}>
              <Text size="caption1" color="secondary">
                Description
              </Text>
              <TextField
                multiline
                aria-label="Description"
                placeholder="Location and details for County Dispatch..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <Button variant="filled" disabled={busy} xstyle={localStyles.sendBtn} onClick={() => void submitIncident()}>
              {busy ? 'Sending…' : 'Send 911 Request'}
            </Button>
            {error && (
              <Text size="caption1" xstyle={localStyles.err}>
                {error}
              </Text>
            )}
          </div>
        </Section>

        <Section>
          <div {...stylex.props(localStyles.card)}>
            <Text size="footnote" color="secondary">
              Active Incidents ({snap.incidents911.length})
            </Text>
            {snap.incidents911.length === 0 ? (
              <Text size="caption1" color="secondary">
                No active 911 tickets.
              </Text>
            ) : (
              snap.incidents911.map((inc) => (
                <div key={inc.incidentId} {...stylex.props(localStyles.ticket)}>
                  <div {...stylex.props(localStyles.ticketTop)}>
                    <Text size="subheadline" weight="semibold">
                      {inc.targetService.toUpperCase()} · {inc.category}
                    </Text>
                    <Text size="caption2" color="secondary">
                      {inc.status}
                    </Text>
                  </div>
                  <Text size="footnote">{inc.description}</Text>
                  {inc.messages.map((m) => (
                    <Text key={m.msgId} size="caption1" color="secondary">
                      {m.senderUsername}: {m.body}
                    </Text>
                  ))}
                  <div {...stylex.props(localStyles.replyRow)}>
                    <TextField
                      aria-label={`Reply to ${inc.incidentId}`}
                      placeholder="Add update..."
                      value={replyText[inc.incidentId] ?? ''}
                      onChange={(e) => setReplyText((prev) => ({ ...prev, [inc.incidentId]: e.target.value }))}
                      xstyle={localStyles.replyInput}
                    />
                    <Button onClick={() => void sendUpdate(inc.incidentId)}>Reply</Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Section>
      </div>
    </Screen>
  )
}

const localStyles = stylex.create({
  sheet: {
    position: 'absolute',
    inset: 0,
    zIndex: 25,
    backgroundColor: app.bg,
    display: 'flex',
    flexDirection: 'column'
  },
  body: {
    flexGrow: 1,
    minHeight: 0,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: space.md,
    paddingLeft: space.lg,
    paddingRight: space.lg,
    paddingBottom: space.xl
  },
  banner: {
    display: 'flex',
    alignItems: 'center',
    gap: space.sm,
    paddingTop: space.sm,
    paddingBottom: space.sm,
    paddingLeft: space.md,
    paddingRight: space.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 69, 58, 0.16)',
    color: colors.red
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: space.sm,
    paddingTop: space.md,
    paddingBottom: space.md,
    paddingLeft: space.md,
    paddingRight: space.md
  },
  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4
  },
  sendBtn: {
    backgroundColor: colors.red,
    color: colors.white,
    fontSize: typeScale.footnote
  },
  err: {
    color: colors.red
  },
  ticket: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    paddingTop: space.sm,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: app.separator
  },
  ticketTop: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  replyRow: {
    display: 'flex',
    gap: space.xs,
    alignItems: 'center',
    marginTop: 4
  },
  replyInput: {
    flexGrow: 1
  }
})
