import { useState } from 'react';
import { LcBadge, LcButton, LcCard, LcEmptyState, LcIcon } from '@liberty-connect/ui-kit';
import type { PhoneBridgeApi, PhoneSnapshotView } from '../types.js';

export function CallsApp({
  api,
  snapshot,
  onUpdate,
}: {
  api: PhoneBridgeApi;
  snapshot: PhoneSnapshotView;
  onUpdate: (next: PhoneSnapshotView) => void;
}) {
  const [targetUser, setTargetUser] = useState('');

  return (
    <div className="lc-stack">
      <div className="lc-warn-banner">
        Companion call signaling only — not real cellular calls or official Roblox voice systems.
      </div>

      <LcCard className="lc-stack">
        <div className="lc-row">
          <input
            aria-label="Call peer username"
            className="lc-input"
            placeholder="Enter peer username or select contact..."
            value={targetUser}
            onChange={(e) => setTargetUser(e.target.value)}
          />
          <LcButton
            onClick={async () => {
              const name = targetUser.trim();
              if (!name) return;
              onUpdate(await api.startCall({ calleeUid: `peer-${name}`, calleeUsername: name }));
              setTargetUser('');
            }}
          >
            <LcIcon name="calls" size={16} />
            Start Signal
          </LcButton>
        </div>

        {snapshot.contacts.length > 0 && (
          <div className="lc-row">
            {snapshot.contacts.map((c) => (
              <LcButton
                key={c.id}
                variant="secondary"
                onClick={async () =>
                  onUpdate(
                    await api.startCall({ calleeUid: `peer-${c.username}`, calleeUsername: c.username }),
                  )
                }
              >
                Call {c.name}
              </LcButton>
            ))}
          </div>
        )}
      </LcCard>

      {snapshot.calls.length === 0 ? (
        <LcEmptyState title="No active or recent call signals" />
      ) : (
        snapshot.calls.map((call) => (
          <LcCard key={call.callId} className="lc-stack">
            <div className="lc-row">
              <strong>
                {call.callerUsername} → {call.calleeUsername}
              </strong>
              <LcBadge
                tone={
                  call.state === 'accepted'
                    ? 'ok'
                    : call.state === 'declined'
                      ? 'danger'
                      : 'warn'
                }
              >
                {call.state}
              </LcBadge>
            </div>
            <div className="lc-row">
              {call.state === 'ringing' && (
                <>
                  <LcButton
                    onClick={async () =>
                      onUpdate(await api.transitionCall({ callId: call.callId, nextState: 'accepted' }))
                    }
                  >
                    Accept
                  </LcButton>
                  <LcButton
                    variant="danger"
                    onClick={async () =>
                      onUpdate(await api.transitionCall({ callId: call.callId, nextState: 'declined' }))
                    }
                  >
                    Decline
                  </LcButton>
                </>
              )}
              {(call.state === 'ringing' || call.state === 'accepted') && (
                <LcButton
                  variant="secondary"
                  onClick={async () =>
                    onUpdate(await api.transitionCall({ callId: call.callId, nextState: 'ended' }))
                  }
                >
                  End / Hang Up
                </LcButton>
              )}
            </div>
          </LcCard>
        ))
      )}
    </div>
  );
}
