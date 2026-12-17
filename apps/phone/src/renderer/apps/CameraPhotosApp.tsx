import { useRef, useState } from 'react';
import { LcBadge, LcButton, LcCard, LcEmptyState, LcIcon, LcSheet } from '@liberty-connect/ui-kit';
import type { PhoneBridgeApi, PhoneSnapshotView } from '../types.js';

export function CameraPhotosApp({
  api,
  snapshot,
  mode,
  onUpdate,
}: {
  api: PhoneBridgeApi;
  snapshot: PhoneSnapshotView;
  mode: 'camera' | 'photos';
  onUpdate: (next: PhoneSnapshotView) => void;
}) {
  const [galleryTab, setGalleryTab] = useState<'all' | 'favorites' | 'trash'>('all');
  const [consentOpen, setConsentOpen] = useState(false);
  const [sources, setSources] = useState<Array<{ id: string; name: string; thumbnailDataUrl: string }>>([]);
  const [selectedSourceName, setSelectedSourceName] = useState<string | null>(null);
  const [recordingMsg, setRecordingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const visibleMedia = snapshot.media.filter((item) => {
    if (galleryTab === 'trash') return item.trashedAt !== null;
    if (galleryTab === 'favorites') return item.trashedAt === null && item.favorite;
    return item.trashedAt === null;
  });

  async function requestCaptureSources() {
    setErrorMsg(null);
    if (!snapshot.captureConsentGranted) {
      setConsentOpen(true);
      return;
    }
    const list = await api.listCaptureSources();
    setSources(list);
  }

  async function grantConsentAndList() {
    await api.setCaptureConsent(true);
    setConsentOpen(false);
    const list = await api.listCaptureSources();
    setSources(list);
  }

  async function captureFromThumbnail(src: { id: string; name: string; thumbnailDataUrl: string }) {
    setSelectedSourceName(src.name);
    const res = await fetch(src.thumbnailDataUrl);
    const buf = new Uint8Array(await res.arrayBuffer());
    const next = await api.savePhotoBytes({
      mediaId: `cap-${Date.now()}`,
      bytes: buf,
      label: `Capture: ${src.name}`,
    });
    onUpdate(next);
  }

  async function handleImportFile(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const next = await api.savePhotoBytes({
        mediaId: `imp-${Date.now()}`,
        bytes: buf,
        label: file.name,
      });
      onUpdate(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rejected invalid image file.');
    }
  }

  function rotationClass(deg: 0 | 90 | 180 | 270, cropped: boolean): string {
    const rot = deg === 0 ? '' : `lc-media-rot-${deg}`;
    const crop = cropped ? 'lc-media-cropped' : '';
    return `lc-cover-media ${rot} ${crop}`.trim();
  }

  return (
    <div className="lc-stack">
      {errorMsg && (
        <div className="lc-error-banner" role="alert">
          {errorMsg}
        </div>
      )}

      {mode === 'camera' && (
        <LcCard className="lc-stack">
          <div className="lc-row">
            <strong>Camera &amp; Capture</strong>
            <LcBadge tone={snapshot.captureConsentGranted ? 'ok' : 'warn'}>
              {snapshot.captureConsentGranted ? 'Explicit Consent Granted' : 'Consent Required'}
            </LcBadge>
          </div>
          <p className="lc-muted">
            Liberty Connect never silently captures your screen, camera, or microphone. Choose a
            source explicitly or import a local PNG/JPEG/WebP image.
          </p>
          <div className="lc-row">
            <LcButton onClick={() => void requestCaptureSources()}>
              <LcIcon name="camera" size={16} />
              Choose Screen / Window Source
            </LcButton>
            <LcButton variant="secondary" onClick={() => fileInputRef.current?.click()}>
              <LcIcon name="upload" size={16} />
              Import Local Photo
            </LcButton>
            <LcButton
              variant="secondary"
              onClick={() =>
                setRecordingMsg(
                  typeof MediaRecorder !== 'undefined'
                    ? 'Silent local recording ready once a source stream is authorized.'
                    : 'Local MediaRecorder unavailable in this environment.',
                )
              }
            >
              Silent Video Check
            </LcButton>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => void handleImportFile(e.target.files?.[0])}
            />
          </div>
          {recordingMsg && <p className="lc-muted">{recordingMsg}</p>}
          {selectedSourceName && <LcBadge>Last capture: {selectedSourceName}</LcBadge>}

          {sources.length > 0 && (
            <div className="lc-stack">
              <strong>Select Approved Capture Source:</strong>
              <div className="lc-app-grid">
                {sources.map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    className="lc-app-tile"
                    onClick={() => void captureFromThumbnail(src)}
                  >
                    <div className="lc-media-thumb">
                      <img src={src.thumbnailDataUrl} alt={src.name} className="lc-cover-media" />
                    </div>
                    <span>{src.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </LcCard>
      )}

      <LcCard className="lc-stack">
        <div className="lc-row">
          <LcButton
            variant={galleryTab === 'all' ? 'primary' : 'secondary'}
            onClick={() => setGalleryTab('all')}
          >
            All Photos
          </LcButton>
          <LcButton
            variant={galleryTab === 'favorites' ? 'primary' : 'secondary'}
            onClick={() => setGalleryTab('favorites')}
          >
            Favorites
          </LcButton>
          <LcButton
            variant={galleryTab === 'trash' ? 'primary' : 'secondary'}
            onClick={() => setGalleryTab('trash')}
          >
            Trash
          </LcButton>
        </div>

        {visibleMedia.length === 0 ? (
          <LcEmptyState
            title="No photos in this view"
            subtitle="Photos are stored locally on your PC under userData/media/."
          />
        ) : (
          visibleMedia.map((item) => (
            <LcCard key={item.mediaId} className="lc-stack">
              <div className="lc-media-thumb">
                <img
                  src={item.dataUrl}
                  alt={item.label}
                  className={rotationClass(item.rotationDeg, item.cropBox !== null)}
                />
              </div>
              <div className="lc-row">
                <strong>{item.label}</strong>
                <LcBadge>
                  {item.width}×{item.height} ({item.mime.replace('image/', '').toUpperCase()})
                </LcBadge>
              </div>
              <div className="lc-row">
                {item.trashedAt === null ? (
                  <>
                    <LcButton
                      variant="secondary"
                      onClick={async () =>
                        onUpdate(await api.mutateMedia({ mediaId: item.mediaId, action: 'favorite' }))
                      }
                    >
                      <LcIcon name="star" size={15} />
                      {item.favorite ? 'Unfavorite' : 'Favorite'}
                    </LcButton>
                    <LcButton
                      variant="secondary"
                      onClick={async () =>
                        onUpdate(await api.mutateMedia({ mediaId: item.mediaId, action: 'rotate' }))
                      }
                    >
                      <LcIcon name="rotate" size={15} />
                      Rotate
                    </LcButton>
                    <LcButton
                      variant="secondary"
                      onClick={async () =>
                        onUpdate(await api.mutateMedia({ mediaId: item.mediaId, action: 'crop' }))
                      }
                    >
                      <LcIcon name="crop" size={15} />
                      Crop
                    </LcButton>
                    <LcButton
                      variant="secondary"
                      onClick={async () => {
                        await api.exportMedia(item.mediaId);
                      }}
                    >
                      <LcIcon name="download" size={15} />
                      Export
                    </LcButton>
                    <LcButton
                      variant="danger"
                      onClick={async () =>
                        onUpdate(await api.mutateMedia({ mediaId: item.mediaId, action: 'softDelete' }))
                      }
                    >
                      <LcIcon name="trash" size={15} />
                      Trash
                    </LcButton>
                  </>
                ) : (
                  <>
                    <LcButton
                      variant="secondary"
                      onClick={async () =>
                        onUpdate(await api.mutateMedia({ mediaId: item.mediaId, action: 'restore' }))
                      }
                    >
                      <LcIcon name="restore" size={15} />
                      Restore
                    </LcButton>
                    <LcButton
                      variant="danger"
                      onClick={async () =>
                        onUpdate(
                          await api.mutateMedia({ mediaId: item.mediaId, action: 'permanentDelete' }),
                        )
                      }
                    >
                      Delete Forever
                    </LcButton>
                  </>
                )}
              </div>
            </LcCard>
          ))
        )}
      </LcCard>

      <LcSheet
        open={consentOpen}
        title="Capture Consent Required"
        onClose={() => setConsentOpen(false)}
      >
        <div className="lc-stack">
          <p>
            Allow Liberty Connect Phone to list local display/window sources for your selected
            capture? Captures are saved only to your local PC unless you explicitly share them.
          </p>
          <div className="lc-row">
            <LcButton variant="secondary" onClick={() => setConsentOpen(false)}>
              Decline
            </LcButton>
            <LcButton onClick={() => void grantConsentAndList()}>
              Allow &amp; Choose Source
            </LcButton>
          </div>
        </div>
      </LcSheet>
    </div>
  );
}
