import { useCallback, useEffect, useState } from 'react';
import {
  LcBadge,
  LcButton,
  LcIcon,
  LcSheet,
  LcToastStack,
  getWallpaperById,
  type LcToastItem,
} from '@liberty-connect/ui-kit';
import { CallsApp } from './apps/CallsApp.js';
import { CameraPhotosApp } from './apps/CameraPhotosApp.js';
import { Emergency911App } from './apps/Emergency911App.js';
import { MapsApp } from './apps/MapsApp.js';
import { MessagesApp } from './apps/MessagesApp.js';
import { StoreCreatorApp } from './apps/StoreCreatorApp.js';
import { UtilitiesApp } from './apps/UtilitiesApp.js';
import { HomeScreen } from './components/HomeScreen.js';
import { LockScreen } from './components/LockScreen.js';
import { OnboardingFlow } from './components/OnboardingFlow.js';
import {
  PHONE_APPS_META,
  getPhoneBridge,
  type PhoneAppId,
  type PhoneSnapshotView,
} from './types.js';

export function App() {
  const [readyLabel, setReadyLabel] = useState('Initializing hardened shell...');
  const [snapshot, setSnapshot] = useState<PhoneSnapshotView | null>(null);
  const [activeApp, setActiveApp] = useState<PhoneAppId | null>(null);
  const [notifSheetOpen, setNotifSheetOpen] = useState(false);
  const [toasts, setToasts] = useState<LcToastItem[]>([]);

  const handleUpdate = useCallback((next: PhoneSnapshotView) => {
    setSnapshot(next);
  }, []);

  const pushToast = useCallback((title: string, body?: string) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), body ? { id, title, body } : { id, title }]);
  }, []);

  useEffect(() => {
    let active = true;
    async function boot() {
      const bridge = getPhoneBridge();
      if (!bridge) {
        if (active) setReadyLabel('Bridge unavailable');
        return;
      }
      const info = await bridge.getRuntimeInfo();
      const snap = await bridge.phone.getSnapshot();
      if (!active) return;
      setSnapshot(snap);
      setReadyLabel(`Ready (${info.appId}, protocol v${info.protocolVersion})`);
    }
    void boot();
    return () => {
      active = false;
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const bridge = getPhoneBridge();
      if (!bridge || !snapshot?.unlocked) return;
      if (!e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'h') {
        e.preventDefault();
        setActiveApp(null);
      } else if (k === 'l') {
        e.preventDefault();
        void bridge.phone.lock().then((next) => {
          setActiveApp(null);
          setSnapshot(next);
        });
      } else if (k === 'n') {
        e.preventDefault();
        setNotifSheetOpen((v) => !v);
      } else if (k === 'm') {
        e.preventDefault();
        setActiveApp('maps');
      } else if (k === '9') {
        e.preventDefault();
        setActiveApp('emergency911');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [snapshot?.unlocked]);

  const bridge = getPhoneBridge();
  const api = bridge?.phone;
  const wallpaper = getWallpaperById(snapshot?.preferences.wallpaperId ?? 'aurora-slate');
  const theme = snapshot?.preferences.theme ?? 'dark';
  const textScale = snapshot?.preferences.textScale ?? 'default';

  const renderActiveApp = () => {
    if (!snapshot || !api || !activeApp) return null;
    switch (activeApp) {
      case 'messages':
        return <MessagesApp api={api} snapshot={snapshot} onUpdate={handleUpdate} />;
      case 'calls':
        return <CallsApp api={api} snapshot={snapshot} onUpdate={handleUpdate} />;
      case 'emergency911':
        return <Emergency911App api={api} snapshot={snapshot} onUpdate={handleUpdate} />;
      case 'camera':
      case 'photos':
        return (
          <CameraPhotosApp
            api={api}
            snapshot={snapshot}
            mode={activeApp}
            onUpdate={handleUpdate}
          />
        );
      case 'maps':
        return <MapsApp snapshot={snapshot} />;
      case 'store':
        return <StoreCreatorApp api={api} snapshot={snapshot} onUpdate={handleUpdate} />;
      default:
        return (
          <UtilitiesApp
            appId={activeApp}
            api={api}
            snapshot={snapshot}
            onUpdate={handleUpdate}
          />
        );
    }
  };

  return (
    <div
      className="lc-ui-root lc-phone-frame"
      data-theme={theme}
      data-text-scale={textScale}
    >
      <img src={wallpaper.dataUrl} alt="" className="lc-phone-wallpaper lc-cover-media" />

      <div className="lc-phone-layer">
        <header className="lc-statusbar">
          <div className="lc-statusbar-group">
            <strong>Liberty Connect</strong>
            <LcBadge>{snapshot?.username ?? 'Phone'}</LcBadge>
            <LcBadge tone={snapshot?.hostStatus.status === 'live' ? 'ok' : 'warn'}>
              {snapshot?.hostStatus.bannerText ?? 'ER:LC Live Feed: Standby (Host closed)'}
            </LcBadge>
          </div>
          {snapshot?.onboardingCompleted && snapshot.unlocked && api && (
            <div className="lc-statusbar-group">
              <LcButton
                variant="secondary"
                aria-label="Notification Center"
                onClick={() => setNotifSheetOpen(true)}
              >
                <LcIcon name="notifications" size={16} />
              </LcButton>
              <LcButton
                variant="secondary"
                aria-label="Toggle Focus Mode"
                onClick={async () =>
                  handleUpdate(
                    await api.updatePreferences({ focusMode: !snapshot.preferences.focusMode }),
                  )
                }
              >
                <LcIcon name={snapshot.preferences.focusMode ? 'moon' : 'sun'} size={16} />
              </LcButton>
              <LcButton
                variant="secondary"
                aria-label="Lock Phone"
                data-testid="lock-phone-btn"
                onClick={async () => {
                  setActiveApp(null);
                  handleUpdate(await api.lock());
                  pushToast('Phone Locked', 'Screen lock enabled.');
                }}
              >
                <LcIcon name="lock" size={16} />
              </LcButton>
            </div>
          )}
        </header>

        <main className="lc-phone-content">
          {!snapshot || !api ? (
            <div className="lc-kit-card">Loading Liberty Connect Phone...</div>
          ) : !snapshot.onboardingCompleted ? (
            <OnboardingFlow api={api} onComplete={handleUpdate} />
          ) : !snapshot.unlocked ? (
            <LockScreen api={api} snapshot={snapshot} onUnlock={handleUpdate} />
          ) : activeApp ? (
            <div className="lc-stack">
              <div className="lc-app-header">
                <LcButton
                  variant="secondary"
                  data-testid="app-back-home"
                  onClick={() => setActiveApp(null)}
                >
                  <LcIcon name="chevronLeft" size={16} />
                  Home
                </LcButton>
                <strong>{PHONE_APPS_META[activeApp].title}</strong>
                <LcIcon name={PHONE_APPS_META[activeApp].icon} size={18} />
              </div>
              {renderActiveApp()}
            </div>
          ) : (
            <HomeScreen
              api={api}
              snapshot={snapshot}
              onOpenApp={(id) => setActiveApp(id)}
              onUpdate={handleUpdate}
            />
          )}
        </main>

        <footer className="lc-phone-footer">
          <span id="status">{readyLabel}</span>
          <span>Liberty Connect Phone</span>
        </footer>
      </div>

      <LcSheet
        open={notifSheetOpen}
        title="Notification Center"
        onClose={() => setNotifSheetOpen(false)}
      >
        <div className="lc-stack">
          {snapshot?.notifications.length ? (
            snapshot.notifications.map((n) => (
              <div key={n.id} className="lc-kit-card">
                <strong>{n.title}</strong>
                <p className="lc-muted">{n.body}</p>
              </div>
            ))
          ) : (
            <p className="lc-muted">No notifications yet.</p>
          )}
          {api && (
            <LcButton
              variant="secondary"
              onClick={async () => handleUpdate(await api.markAllNotificationsRead())}
            >
              Mark All Read
            </LcButton>
          )}
        </div>
      </LcSheet>

      <LcToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
