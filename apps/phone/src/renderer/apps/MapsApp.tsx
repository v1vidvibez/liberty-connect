import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MapGuideSchema,
  ROUTE_HONESTY_DISCLAIMER,
  applyTelemetryTick,
  applyUserPan,
  applyUserZoom,
  computeRoute,
  createCameraState,
  recenterCamera,
  searchGuide,
  type CameraState,
  type ComputedRoute,
  type GuideSearchHit,
  type MapPixel,
} from '@liberty-connect/map-core';
import { LcBadge, LcButton, LcCard, LcIcon } from '@liberty-connect/ui-kit';
import starterGuideRaw from '../../../../../assets/map/starter-guide.json';
import placeholderMapUrl from '../../../../../assets/map/placeholder-map.svg';
import type { PhoneSnapshotView } from '../types.js';

const GUIDE = MapGuideSchema.parse(starterGuideRaw);

export function MapsApp({ snapshot }: { snapshot: PhoneSnapshotView }) {
  const [query, setQuery] = useState('');
  const [manualStart, setManualStart] = useState<MapPixel>({ u: 420, v: 1080 });
  const [manualEnd, setManualEnd] = useState<MapPixel | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<string>('Downtown Plaza');
  const [route, setRoute] = useState<ComputedRoute | null>(null);
  const [speechEnabled, setSpeechEnabled] = useState(false);
  const [camera, setCamera] = useState<CameraState>(() =>
    createCameraState({ u: 1024, v: 1024 }, 1),
  );
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const hits: GuideSearchHit[] = useMemo(() => searchGuide(GUIDE, query, 8), [query]);

  // Listen for live telemetry ticks (and deterministic test telemetry pushes)
  useEffect(() => {
    const onTick = (ev: Event) => {
      const detail = (ev as CustomEvent<{ u?: number; v?: number }>).detail;
      const target: MapPixel = {
        u: typeof detail?.u === 'number' ? detail.u : 1520,
        v: typeof detail?.v === 'number' ? detail.v : 560,
      };
      setCamera((prev) => applyTelemetryTick(prev, target, 180));
    };
    window.addEventListener('lc:test-telemetry-tick', onTick);
    return () => window.removeEventListener('lc:test-telemetry-tick', onTick);
  }, []);

  function runRouteTo(dest: MapPixel, label: string) {
    setManualEnd(dest);
    setSelectedLabel(label);
    const computed = computeRoute(GUIDE, manualStart, dest);
    setRoute(computed);

    if (speechEnabled && typeof window.speechSynthesis !== 'undefined' && computed.steps[0]) {
      const utt = new SpeechSynthesisUtterance(computed.steps[0].instruction);
      window.speechSynthesis.speak(utt);
    }
  }

  const viewW = GUIDE.width / camera.zoom;
  const viewH = GUIDE.height / camera.zoom;
  const viewX = camera.center.u - viewW / 2;
  const viewY = camera.center.v - viewH / 2;

  return (
    <div className="lc-stack">
      {!snapshot.calibration.verified && (
        <div className="lc-warn-banner" role="status" data-testid="map-unverified-banner">
          <strong>Calibration Unverified:</strong> Live player markers and live telemetry routing
          are hidden until at least 3 verified (street, postal) anchors lock.{' '}
          {snapshot.calibration.lastReason ?? ''}
        </div>
      )}

      <LcCard className="lc-stack">
        <div className="lc-row">
          <input
            aria-label="Search landmarks, roads, or postals"
            className="lc-input"
            placeholder="Search Sheriff, Hospital, Highway 55, Postal 101..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <LcButton
            variant={speechEnabled ? 'primary' : 'secondary'}
            onClick={() => setSpeechEnabled((v) => !v)}
          >
            <LcIcon name="volume" size={16} />
            {speechEnabled ? 'Voice On' : 'Voice Off'}
          </LcButton>
        </div>

        {hits.length > 0 && (
          <div className="lc-row">
            {hits.map((h) => (
              <LcButton
                key={`${h.kind}-${h.label}`}
                variant="secondary"
                onClick={() => runRouteTo(h.map, h.label)}
              >
                <LcIcon name="pin" size={14} />
                {h.label}
              </LcButton>
            ))}
          </div>
        )}
      </LcCard>

      <div
        className="lc-map-viewport"
        data-testid="map-viewport"
        data-camera-mode={camera.mode}
        data-camera-zoom={camera.zoom.toFixed(2)}
        data-camera-center={`${Math.round(camera.center.u)},${Math.round(camera.center.v)}`}
        onPointerDown={(e) => {
          dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.lastX;
          const dy = e.clientY - dragRef.current.lastY;
          dragRef.current.lastX = e.clientX;
          dragRef.current.lastY = e.clientY;
          setCamera((prev) => applyUserPan(prev, -dx * (2 / prev.zoom), -dy * (2 / prev.zoom)));
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onWheel={(e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.15 : 0.87;
          setCamera((prev) => applyUserZoom(prev, prev.zoom * factor));
        }}
        onDoubleClick={() => {
          // Allow placing a manual pin via double-click near current center offset
          const pin = {
            u: Math.round(camera.center.u + 120),
            v: Math.round(camera.center.v - 80),
          };
          runRouteTo(pin, 'Manual Pin');
        }}
      >
        <div className="lc-map-controls">
          <LcButton
            variant="secondary"
            aria-label="Zoom In"
            data-testid="map-zoom-in"
            onClick={() => setCamera((prev) => applyUserZoom(prev, prev.zoom * 1.25))}
          >
            +
          </LcButton>
          <LcButton
            variant="secondary"
            aria-label="Zoom Out"
            data-testid="map-zoom-out"
            onClick={() => setCamera((prev) => applyUserZoom(prev, prev.zoom * 0.8))}
          >
            -
          </LcButton>
          <LcButton
            variant="secondary"
            aria-label="Pan East"
            data-testid="map-pan-east"
            onClick={() => setCamera((prev) => applyUserPan(prev, 140, -60))}
          >
            Pan
          </LcButton>
          <LcButton
            variant={camera.mode === 'manual' ? 'primary' : 'secondary'}
            aria-label="Recenter camera"
            data-testid="map-recenter"
            onClick={() => setCamera((prev) => recenterCamera(prev, { u: 1024, v: 1024 }))}
          >
            <LcIcon name="recenter" size={16} />
            Recenter
          </LcButton>
        </div>

        <svg
          width="100%"
          height="100%"
          viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
          aria-label="Liberty County Map Canvas"
        >
          <image href={placeholderMapUrl} x={0} y={0} width={GUIDE.width} height={GUIDE.height} />

          {GUIDE.landmarks.map((lm) => (
            <g key={lm.id}>
              <circle cx={lm.map.u} cy={lm.map.v} r={14} fill="#3b82f6" opacity={0.85} />
              <text x={lm.map.u + 18} y={lm.map.v + 5} fill="#e2e8f0" fontSize={22}>
                {lm.name}
              </text>
            </g>
          ))}

          {route?.segments.map((seg, i) => (
            <line
              key={`${i}-${seg.roadName}`}
              x1={seg.from.u}
              y1={seg.from.v}
              x2={seg.to.u}
              y2={seg.to.v}
              stroke={seg.estimatedConnector ? '#f59e0b' : '#22d3ee'}
              strokeWidth={10}
              strokeDasharray={seg.estimatedConnector ? '18 12' : undefined}
            />
          ))}

          <circle cx={manualStart.u} cy={manualStart.v} r={16} fill="#10b981" />
          {manualEnd && <circle cx={manualEnd.u} cy={manualEnd.v} r={16} fill="#ef4444" />}

          {/* Live player markers are strictly hidden while calibration is Unverified */}
          {snapshot.calibration.verified &&
            snapshot.livePlayers.map((p) => (
              <circle
                key={p.username}
                cx={1024}
                cy={1024}
                r={12}
                fill="#a855f7"
                data-testid={`live-player-${p.username}`}
              />
            ))}
        </svg>
      </div>

      <LcCard className="lc-stack">
        <div className="lc-row">
          <LcBadge>Mode: {camera.mode}</LcBadge>
          <LcBadge>Zoom: {camera.zoom.toFixed(2)}x</LcBadge>
          <LcButton
            variant="secondary"
            onClick={() => {
              setManualStart({ u: 300, v: 1080 });
              runRouteTo({ u: 1850, v: 1320 }, 'East Springfield Pin');
            }}
          >
            Route Demo Pin (with Estimated Connector)
          </LcButton>
        </div>

        <p className="lc-muted">{ROUTE_HONESTY_DISCLAIMER}</p>

        {route && (
          <div className="lc-stack">
            <strong>Route to {selectedLabel}</strong>
            {route.hasEstimatedConnectors && (
              <LcBadge tone="warn">Includes Estimated connector off-graph segment</LcBadge>
            )}
            <ol>
              {route.steps.map((s, idx) => (
                <li key={idx}>
                  {s.instruction}{' '}
                  {s.estimatedConnector && <LcBadge tone="warn">Estimated connector</LcBadge>}
                </li>
              ))}
            </ol>
          </div>
        )}
      </LcCard>
    </div>
  );
}
