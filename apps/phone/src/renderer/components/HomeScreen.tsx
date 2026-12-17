import { useState } from 'react';
import { LcBadge, LcButton, LcCard, LcIcon, LcSheet } from '@liberty-connect/ui-kit';
import { PHONE_APPS_META, type PhoneAppId, type PhoneBridgeApi, type PhoneSnapshotView } from '../types.js';

export function HomeScreen({
  api,
  snapshot,
  onOpenApp,
  onUpdate,
}: {
  api: PhoneBridgeApi;
  snapshot: PhoneSnapshotView;
  onOpenApp: (id: PhoneAppId) => void;
  onUpdate: (next: PhoneSnapshotView) => void;
}) {
  const [draggedApp, setDraggedApp] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);

  const dueReminders = snapshot.reminders.filter((r) => !r.completed).length;
  const unreadNotifs = snapshot.notifications.filter((n) => !n.read).length;

  const folderedAppIds = new Set(snapshot.homeLayout.folders.flatMap((f) => f.appIds));
  const visibleOrder = snapshot.homeLayout.appOrder.filter((id) => !folderedAppIds.has(id));

  async function reorderApps(targetAppId: string) {
    if (!draggedApp || draggedApp === targetAppId) return;
    const order = [...snapshot.homeLayout.appOrder];
    const fromIdx = order.indexOf(draggedApp);
    const toIdx = order.indexOf(targetAppId);
    if (fromIdx < 0 || toIdx < 0) return;
    order.splice(fromIdx, 1);
    order.splice(toIdx, 0, draggedApp);
    const next = await api.updateHomeLayout({ ...snapshot.homeLayout, appOrder: order });
    setDraggedApp(null);
    onUpdate(next);
  }

  async function createFolder() {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const starterApps = visibleOrder.slice(0, 2);
    const folder = {
      folderId: `fld-${Date.now()}`,
      name: trimmed,
      appIds: starterApps,
    };
    const next = await api.updateHomeLayout({
      ...snapshot.homeLayout,
      folders: [...snapshot.homeLayout.folders, folder],
    });
    setNewFolderName('');
    onUpdate(next);
  }

  async function dissolveFolder(folderId: string) {
    const next = await api.updateHomeLayout({
      ...snapshot.homeLayout,
      folders: snapshot.homeLayout.folders.filter((f) => f.folderId !== folderId),
    });
    setOpenFolderId(null);
    onUpdate(next);
  }

  const activeFolder = snapshot.homeLayout.folders.find((f) => f.folderId === openFolderId) ?? null;

  return (
    <div className="lc-stack">
      <div className="lc-widget-strip" aria-label="Home Widgets">
        <LcCard>
          <div className="lc-row">
            <LcIcon name="signal" size={18} />
            <strong>Feed Status</strong>
          </div>
          <p className="lc-muted">{snapshot.hostStatus.bannerText}</p>
        </LcCard>
        <LcCard>
          <div className="lc-row">
            <LcIcon name="reminders" size={18} />
            <strong>Tasks &amp; Alerts</strong>
          </div>
          <p className="lc-muted">
            {dueReminders} open reminder(s) • {unreadNotifs} unread alert(s)
          </p>
        </LcCard>
        <LcCard>
          <div className="lc-row">
            <LcIcon name="wallet" size={18} />
            <strong>Roleplay Points</strong>
          </div>
          <p className="lc-muted">{snapshot.walletBalance} RP (companion only)</p>
        </LcCard>
      </div>

      <LcCard>
        <div className="lc-row">
          <input
            aria-label="New folder name"
            className="lc-input"
            placeholder="Create folder from top 2 apps..."
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
          />
          <LcButton variant="secondary" onClick={() => void createFolder()}>
            <LcIcon name="folder" size={16} />
            Add Folder
          </LcButton>
        </div>
      </LcCard>

      <div className="lc-app-grid" aria-label="App Grid">
        {snapshot.homeLayout.folders.map((folder) => (
          <button
            key={folder.folderId}
            type="button"
            className="lc-app-tile"
            onClick={() => setOpenFolderId(folder.folderId)}
          >
            <span className="lc-app-icon-pill">
              <LcIcon name="folder" size={22} />
            </span>
            <span>{folder.name}</span>
          </button>
        ))}

        {visibleOrder.map((appId) => {
          const meta = PHONE_APPS_META[appId as PhoneAppId];
          if (!meta) return null;
          return (
            <button
              key={meta.id}
              type="button"
              draggable
              className="lc-app-tile"
              data-testid={`app-tile-${meta.id}`}
              onDragStart={() => setDraggedApp(meta.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => void reorderApps(meta.id)}
              onClick={() => onOpenApp(meta.id)}
            >
              <span className="lc-app-icon-pill">
                <LcIcon name={meta.icon} size={22} />
              </span>
              <span>{meta.title}</span>
            </button>
          );
        })}
      </div>

      <div className="lc-dock" aria-label="App Dock">
        {snapshot.homeLayout.dock.map((appId) => {
          const meta = PHONE_APPS_META[appId as PhoneAppId];
          if (!meta) return null;
          return (
            <LcButton
              key={meta.id}
              variant="secondary"
              onClick={() => onOpenApp(meta.id)}
              aria-label={`Dock ${meta.title}`}
            >
              <LcIcon name={meta.icon} size={18} />
              {meta.title}
            </LcButton>
          );
        })}
      </div>

      <LcSheet
        open={activeFolder !== null}
        title={activeFolder?.name ?? 'Folder'}
        onClose={() => setOpenFolderId(null)}
      >
        {activeFolder && (
          <div className="lc-stack">
            <div className="lc-app-grid">
              {activeFolder.appIds.map((id) => {
                const meta = PHONE_APPS_META[id as PhoneAppId];
                if (!meta) return null;
                return (
                  <button
                    key={meta.id}
                    type="button"
                    className="lc-app-tile"
                    onClick={() => {
                      setOpenFolderId(null);
                      onOpenApp(meta.id);
                    }}
                  >
                    <span className="lc-app-icon-pill">
                      <LcIcon name={meta.icon} size={22} />
                    </span>
                    <span>{meta.title}</span>
                  </button>
                );
              })}
            </div>
            <div className="lc-row">
              <LcBadge>{activeFolder.appIds.length} app(s)</LcBadge>
              <LcButton variant="danger" onClick={() => void dissolveFolder(activeFolder.folderId)}>
                Dissolve Folder
              </LcButton>
            </div>
          </div>
        )}
      </LcSheet>
    </div>
  );
}
