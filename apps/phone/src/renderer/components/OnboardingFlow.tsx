import { useState } from 'react';
import {
  LcBadge,
  LcButton,
  LcCard,
  LcIcon,
  type LcTextScale,
  type LcThemeMode,
} from '@liberty-connect/ui-kit';
import type { PhoneBridgeApi, PhoneSnapshotView } from '../types.js';

export function OnboardingFlow({
  api,
  onComplete,
}: {
  api: PhoneBridgeApi;
  onComplete: (next: PhoneSnapshotView) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [theme, setTheme] = useState<LcThemeMode>('dark');
  const [textScale, setTextScale] = useState<LcTextScale>('default');
  const [username, setUsername] = useState('PlayerOne');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function finishOnboarding() {
    if (!/^\d{4,8}$/.test(pin)) {
      setError('PIN must be 4 to 8 digits.');
      return;
    }
    if (pin !== confirmPin) {
      setError('PIN confirmation does not match.');
      return;
    }
    setError(null);
    const snap = await api.completeOnboarding({
      theme,
      textScale,
      pin,
      username,
    });
    onComplete(snap);
  }

  return (
    <LcCard className="lc-stack">
      <div className="lc-row">
        <LcIcon name="shield" size={22} />
        <strong>Welcome to Liberty Connect Phone</strong>
        <LcBadge>Step {step} of 5</LcBadge>
      </div>

      {error && (
        <div className="lc-error-banner" role="alert">
          {error}
        </div>
      )}

      {step === 1 && (
        <div className="lc-stack">
          <h3>1. Appearance &amp; Readability</h3>
          <div className="lc-form-field">
            <label htmlFor="onb-user">In-Game Roblox Username</label>
            <input
              id="onb-user"
              className="lc-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="lc-form-field">
            <label htmlFor="onb-theme">Theme</label>
            <select
              id="onb-theme"
              className="lc-select"
              value={theme}
              onChange={(e) => setTheme(e.target.value as LcThemeMode)}
            >
              <option value="dark">Dark Slate</option>
              <option value="light">Light Daylight</option>
            </select>
          </div>
          <div className="lc-form-field">
            <label htmlFor="onb-scale">Text Size</label>
            <select
              id="onb-scale"
              className="lc-select"
              value={textScale}
              onChange={(e) => setTextScale(e.target.value as LcTextScale)}
            >
              <option value="small">Small</option>
              <option value="default">Default</option>
              <option value="large">Large</option>
              <option value="xl">Extra Large</option>
            </select>
          </div>
          <LcButton onClick={() => setStep(2)}>Continue</LcButton>
        </div>
      )}

      {step === 2 && (
        <div className="lc-stack">
          <h3>2. Create Local Screen-Lock PIN</h3>
          <div className="lc-warn-banner">
            Screen lock only — does not provide full-disk encryption. Keep your Windows account
            secured for OS-level protection.
          </div>
          <div className="lc-form-field">
            <label htmlFor="onb-pin">Local PIN (4–8 digits)</label>
            <input
              id="onb-pin"
              type="password"
              inputMode="numeric"
              className="lc-input"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </div>
          <div className="lc-form-field">
            <label htmlFor="onb-pin-confirm">Confirm PIN</label>
            <input
              id="onb-pin-confirm"
              type="password"
              inputMode="numeric"
              className="lc-input"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
            />
          </div>
          <div className="lc-row">
            <LcButton variant="secondary" onClick={() => setStep(1)}>
              Back
            </LcButton>
            <LcButton
              onClick={() => {
                if (!/^\d{4,8}$/.test(pin) || pin !== confirmPin) {
                  setError('Enter matching 4–8 digit PINs.');
                  return;
                }
                setError(null);
                setStep(3);
              }}
            >
              Next
            </LcButton>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="lc-stack">
          <h3>3. Security &amp; Privacy Architecture</h3>
          <p>
            Only the Host app ever holds the ER:LC <code>Server-Key</code>. This Phone stores
            photos locally in your Windows user profile and uses ephemeral Firebase relays that
            purge after delivery.
          </p>
          <p className="lc-muted">
            When the Host PC is closed, Phone continues operating directly against Firebase RTDB
            in Standby mode.
          </p>
          <div className="lc-row">
            <LcButton variant="secondary" onClick={() => setStep(2)}>
              Back
            </LcButton>
            <LcButton onClick={() => setStep(4)}>Next</LcButton>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="lc-stack">
          <h3>4. Host Connection (Optional)</h3>
          <p className="lc-muted">
            You can connect to your server&apos;s Firebase project and pairing invite now or later
            inside the Connection app.
          </p>
          <div className="lc-row">
            <LcButton variant="secondary" onClick={() => setStep(3)}>
              Back
            </LcButton>
            <LcButton onClick={() => setStep(5)}>Skip for Standalone Use</LcButton>
          </div>
        </div>
      )}

      {step === 5 && (
        <div className="lc-stack">
          <h3>5. Shortcuts &amp; Gestures</h3>
          <ul>
            <li>
              <strong>Alt+H</strong>: Return to Home Screen
            </li>
            <li>
              <strong>Alt+L</strong>: Lock Phone
            </li>
            <li>
              <strong>Alt+N</strong>: Open Notification Center
            </li>
            <li>
              <strong>Alt+M</strong>: Open Maps
            </li>
            <li>
              <strong>Alt+9</strong>: Open Private 911
            </li>
          </ul>
          <div className="lc-row">
            <LcButton variant="secondary" onClick={() => setStep(4)}>
              Back
            </LcButton>
            <LcButton onClick={() => void finishOnboarding()}>Finish &amp; Launch Phone</LcButton>
          </div>
        </div>
      )}
    </LcCard>
  );
}
