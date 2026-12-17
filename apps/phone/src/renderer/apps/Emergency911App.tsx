import { useState } from 'react';
import type { EmergencyServiceTarget } from '@liberty-connect/protocol';
import { LcBadge, LcButton, LcCard, LcEmptyState } from '@liberty-connect/ui-kit';
import type { PhoneBridgeApi, PhoneSnapshotView } from '../types.js';

export function Emergency911App({
  api,
  snapshot,
  onUpdate,
}: {
  api: PhoneBridgeApi;
  snapshot: PhoneSnapshotView;
  onUpdate: (next: PhoneSnapshotView) => void;
}) {
  const [targetService, setTargetService] = useState<EmergencyServiceTarget>('police');
  const [category, setCategory] = useState('Traffic / Disturbance');
  const [description, setDescription] = useState('');
  const [attachPin, setAttachPin] = useState(false);
  const [replyText, setReplyText] = useState<Record<string, string>>({});

  async function submit911() {
    if (!description.trim()) return;
    const next = await api.create911({
      targetService,
      category,
      description,
      pin: attachPin ? { u: 520, v: 960, label: 'Liberty Blvd' } : null,
    });
    setDescription('');
    setAttachPin(false);
    onUpdate(next);
  }

  return (
    <div className="lc-stack">
      <div className="lc-warn-banner" role="note">
        Private roleplay companion 911 — not a real-world emergency service.
      </div>

      <LcCard className="lc-stack">
        <h3>Submit Roleplay 911 Request</h3>
        <div className="lc-form-field">
          <label htmlFor="e911-service">Target Agency</label>
          <select
            id="e911-service"
            className="lc-select"
            value={targetService}
            onChange={(e) => setTargetService(e.target.value as EmergencyServiceTarget)}
          >
            <option value="police">Police / Sheriff</option>
            <option value="fire_ems">Fire / EMS</option>
            <option value="both">Both Police &amp; Fire/EMS</option>
          </select>
        </div>
        <div className="lc-form-field">
          <label htmlFor="e911-cat">Category</label>
          <input
            id="e911-cat"
            className="lc-input"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        </div>
        <div className="lc-form-field">
          <label htmlFor="e911-desc">Description</label>
          <textarea
            id="e911-desc"
            className="lc-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the RP emergency location and situation..."
          />
        </div>
        <label className="lc-row">
          <input
            type="checkbox"
            checked={attachPin}
            onChange={(e) => setAttachPin(e.target.checked)}
          />
          Include map pin
        </label>
        <LcButton onClick={() => void submit911()}>Send 911 Request</LcButton>
      </LcCard>

      {snapshot.incidents911.length === 0 ? (
        <LcEmptyState title="No 911 requests submitted" />
      ) : (
        snapshot.incidents911.map((inc) => (
          <LcCard key={inc.incidentId} className="lc-stack">
            <div className="lc-row">
              <strong>{inc.category}</strong>
              <LcBadge>{inc.targetService}</LcBadge>
              <LcBadge tone="ok">{inc.status}</LcBadge>
            </div>
            <p>{inc.description}</p>
            {inc.messages.map((m) => (
              <div key={m.msgId} className="lc-muted">
                <strong>{m.senderUsername}:</strong> {m.body}
              </div>
            ))}
            <div className="lc-row">
              <input
                aria-label={`Reply to ${inc.incidentId}`}
                className="lc-input"
                placeholder="Add incident update..."
                value={replyText[inc.incidentId] ?? ''}
                onChange={(e) =>
                  setReplyText((prev) => ({ ...prev, [inc.incidentId]: e.target.value }))
                }
              />
              <LcButton
                variant="secondary"
                onClick={async () => {
                  const text = (replyText[inc.incidentId] ?? '').trim();
                  if (!text) return;
                  const next = await api.add911Message({ incidentId: inc.incidentId, body: text });
                  setReplyText((prev) => ({ ...prev, [inc.incidentId]: '' }));
                  onUpdate(next);
                }}
              >
                Send Update
              </LcButton>
            </div>
          </LcCard>
        ))
      )}
    </div>
  );
}
