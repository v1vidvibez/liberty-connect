import { useState } from 'react';
import { LcBadge, LcButton, LcCard, LcIcon } from '@liberty-connect/ui-kit';
import type { PhoneBridgeApi, PhoneSnapshotView } from '../types.js';

export function LockScreen({
  api,
  snapshot,
  onUnlock,
}: {
  api: PhoneBridgeApi;
  snapshot: PhoneSnapshotView;
  onUnlock: (next: PhoneSnapshotView) => void;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submitPin(candidate: string) {
    const res = await api.unlockPin(candidate);
    if (res.ok) {
      setError(null);
      setPin('');
      onUnlock(res.snapshot);
    } else {
      setError('Incorrect PIN.');
      setPin('');
    }
  }

  return (
    <LcCard className="lc-lock-panel">
      <div className="lc-stack">
        <div className="lc-row">
          <LcIcon name="lock" size={22} />
          <strong>Liberty Connect Locked</strong>
        </div>
        <p className="lc-muted">{snapshot.username} — Screen lock only</p>
        {snapshot.preferences.focusMode && <LcBadge tone="warn">Focus Mode Active</LcBadge>}

        {error && (
          <div className="lc-error-banner" role="alert">
            {error}
          </div>
        )}

        <div className="lc-form-field">
          <label htmlFor="lock-pin-input">Enter PIN</label>
          <input
            id="lock-pin-input"
            type="password"
            inputMode="numeric"
            className="lc-input"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitPin(pin);
            }}
          />
        </div>

        <div className="lc-keypad" aria-label="PIN keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Unlock'].map((key) => (
            <LcButton
              key={key}
              variant={key === 'Unlock' ? 'primary' : 'secondary'}
              onClick={() => {
                if (key === 'Clear') setPin('');
                else if (key === 'Unlock') void submitPin(pin);
                else setPin((p) => (p.length < 8 ? p + key : p));
              }}
            >
              {key}
            </LcButton>
          ))}
        </div>
      </div>
    </LcCard>
  );
}
