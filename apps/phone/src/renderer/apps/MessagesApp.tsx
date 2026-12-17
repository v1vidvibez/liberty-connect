import { useState } from 'react';
import { LcBadge, LcButton, LcCard, LcEmptyState, LcIcon } from '@liberty-connect/ui-kit';
import type { PhoneBridgeApi, PhoneSnapshotView } from '../types.js';

export function MessagesApp({
  api,
  snapshot,
  onUpdate,
}: {
  api: PhoneBridgeApi;
  snapshot: PhoneSnapshotView;
  onUpdate: (next: PhoneSnapshotView) => void;
}) {
  const [threadId, setThreadId] = useState('lobby');
  const [newDmPeer, setNewDmPeer] = useState('');
  const [body, setBody] = useState('');
  const [attachMediaId, setAttachMediaId] = useState('');
  const [includePin, setIncludePin] = useState(false);

  const threadIds = Object.keys(snapshot.threads);
  const activeMessages = snapshot.threads[threadId] ?? [];
  const isMuted = snapshot.mutedThreads.includes(threadId);
  const activePhotos = snapshot.media.filter((m) => m.trashedAt === null);
  const mediaById = new Map(snapshot.media.map((m) => [m.mediaId, m]));

  async function handleSend() {
    if (!body.trim()) return;
    const next = await api.sendMessage({
      threadId,
      body,
      ...(attachMediaId ? { attachMediaId } : {}),
      ...(includePin ? { pin: { u: 1040, v: 1040, label: 'Hwy 55 Central' } } : {}),
    });
    setBody('');
    setAttachMediaId('');
    setIncludePin(false);
    onUpdate(next);
  }

  return (
    <div className="lc-stack">
      <LcCard>
        <div className="lc-row">
          <strong>Thread:</strong>
          <select
            aria-label="Select message thread"
            className="lc-select"
            value={threadId}
            onChange={(e) => setThreadId(e.target.value)}
          >
            {threadIds.map((id) => (
              <option key={id} value={id}>
                {id === 'lobby' ? 'Server Lobby' : `DM: ${id}`}
              </option>
            ))}
          </select>
          <LcButton
            variant="secondary"
            onClick={async () => onUpdate(await api.toggleThreadMute(threadId))}
          >
            <LcIcon name={isMuted ? 'bellOff' : 'bell'} size={16} />
            {isMuted ? 'Muted' : 'Mute'}
          </LcButton>
        </div>

        <div className="lc-row">
          <input
            aria-label="Start DM with username"
            className="lc-input"
            placeholder="Start DM thread (e.g. DeputyMaya)..."
            value={newDmPeer}
            onChange={(e) => setNewDmPeer(e.target.value)}
          />
          <LcButton
            variant="secondary"
            onClick={() => {
              const target = newDmPeer.trim();
              if (!target) return;
              setThreadId(`dm-${target}`);
              setNewDmPeer('');
            }}
          >
            Open DM
          </LcButton>
        </div>
      </LcCard>

      <LcCard className="lc-stack">
        {activeMessages.length === 0 ? (
          <LcEmptyState
            title="No messages yet"
            subtitle="Messages route through Firebase RTDB with ephemeral photo relay purge."
          />
        ) : (
          activeMessages.map((m) => {
            const media = m.mediaId ? mediaById.get(m.mediaId) : undefined;
            return (
              <div key={m.msgId} className="lc-kit-card">
                <div className="lc-row">
                  <strong>{m.senderUsername}</strong>
                  <span className="lc-muted">{new Date(m.createdAt).toLocaleTimeString()}</span>
                </div>
                <p>{m.body}</p>
                {m.pin && (
                  <LcBadge>
                    <LcIcon name="pin" size={14} /> Map Pin ({m.pin.u}, {m.pin.v})
                  </LcBadge>
                )}
                {m.mediaId &&
                  (media ? (
                    <div className="lc-media-thumb">
                      <img src={media.dataUrl} alt={media.label} className="lc-cover-media" />
                    </div>
                  ) : (
                    <LcBadge tone="warn">Expired / Not downloaded locally</LcBadge>
                  ))}
              </div>
            );
          })
        )}
      </LcCard>

      <LcCard className="lc-stack">
        <div className="lc-row">
          <select
            aria-label="Attach local photo"
            className="lc-select"
            value={attachMediaId}
            onChange={(e) => setAttachMediaId(e.target.value)}
          >
            <option value="">No photo attachment</option>
            {activePhotos.map((m) => (
              <option key={m.mediaId} value={m.mediaId}>
                Photo: {m.label} ({m.width}x{m.height})
              </option>
            ))}
          </select>
          <label className="lc-row">
            <input
              type="checkbox"
              checked={includePin}
              onChange={(e) => setIncludePin(e.target.checked)}
            />
            Attach Map Pin
          </label>
        </div>

        <div className="lc-row">
          <input
            aria-label="Message text"
            className="lc-input"
            placeholder="Type message..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSend();
            }}
          />
          <LcButton onClick={() => void handleSend()}>
            <LcIcon name="send" size={16} />
            Send
          </LcButton>
        </div>
      </LcCard>
    </div>
  );
}
