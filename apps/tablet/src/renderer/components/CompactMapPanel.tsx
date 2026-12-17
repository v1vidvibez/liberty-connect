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
  type MapPixel,
} from '@liberty-connect/map-core';
import { LcIcon } from '@liberty-connect/ui-kit';
import starterGuideRaw from '../../../../../assets/map/starter-guide.json';
import placeholderMapUrl from '../../../../../assets/map/placeholder-map.svg';
import type { TabletSnapshotView } from '../types.js';

const GUIDE = MapGuideSchema.parse(starterGuideRaw);

export function CompactMapPanel({ snapshot }: { snapshot: TabletSnapshotView }) {
  const [query, setQuery] = useState('');
  const [camera, setCamera] = useState<CameraState>(() =>
    createCameraState({ u: 1024, v: 1024 }, 1),
  );
  const [route, setRoute] = useState<ComputedRoute | null>(null);
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const hits = useMemo(() => searchGuide(GUIDE, query, 5), [query]);

  useEffect(() => {
    if (snapshot.activeMapDestination) {
      const dest: MapPixel = {
        u: snapshot.activeMapDestination.u,
        v: snapshot.activeMapDestination.v,
      };
      setRoute(computeRoute(GUIDE, { u: 460, v: 1180 }, dest));
    } else {
      setRoute(null);
    }
  }, [snapshot.activeMapDestination]);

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

  const viewW = GUIDE.width / camera.zoom;
  const viewH = GUIDE.height / camera.zoom;
  const viewX = camera.center.u - viewW / 2;
  const viewY = camera.center.v - viewH / 2;

  return (
    <div className="lc-mdt-stack">
      <div className="lc-section-header">
        <div className="lc-section-title-group">
          <span className="lc-amber-stripe" aria-hidden="true" />
          <span className="lc-section-title">TACTICAL MAP</span>
        </div>
        <div className="lc-mdt-row">
          <span className="lc-status-code">{camera.mode}</span>
          <span className="lc-status-code">{camera.zoom.toFixed(2)}x</span>
        </div>
      </div>

      {!snapshot.calibration.verified && (
        <div className="lc-mdt-banner-warn" data-testid="tablet-map-unverified">
          <span>
            Unverified Calibration — live player markers and live telemetry routing hidden.
          </span>
        </div>
      )}

      <input
        aria-label="Map guide search"
        className="lc-mdt-input"
        placeholder="Search postal / landmark..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {hits.length > 0 && (
        <div className="lc-mdt-btn-row">
          {hits.map((h) => (
            <button
              key={h.label}
              type="button"
              className="lc-mdt-btn"
              onClick={() => setRoute(computeRoute(GUIDE, { u: 460, v: 1180 }, h.map))}
            >
              {h.label}
            </button>
          ))}
        </div>
      )}

      <div
        className="lc-mdt-map-box"
        data-testid="tablet-map-viewport"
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
      >
        <div className="lc-mdt-map-controls">
          <button
            type="button"
            className="lc-mdt-btn"
            data-testid="tablet-map-zoom-in"
            onClick={() => setCamera((prev) => applyUserZoom(prev, prev.zoom * 1.25))}
          >
            +
          </button>
          <button
            type="button"
            className="lc-mdt-btn"
            data-testid="tablet-map-pan"
            onClick={() => setCamera((prev) => applyUserPan(prev, 120, -60))}
          >
            Pan
          </button>
          <button
            type="button"
            className={`lc-mdt-btn ${camera.mode === 'manual' ? 'lc-mdt-btn-blue' : ''}`}
            data-testid="tablet-map-recenter"
            aria-label="Recenter tactical map"
            onClick={() => setCamera((prev) => recenterCamera(prev, { u: 1024, v: 1024 }))}
          >
            <LcIcon name="recenter" size={14} />
          </button>
        </div>

        <svg width="100%" height="100%" viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}>
          <image href={placeholderMapUrl} x={0} y={0} width={GUIDE.width} height={GUIDE.height} />
          {route?.segments.map((seg, idx) => (
            <line
              key={idx}
              x1={seg.from.u}
              y1={seg.from.v}
              x2={seg.to.u}
              y2={seg.to.v}
              stroke={seg.estimatedConnector ? '#f59e0b' : '#38bdf8'}
              strokeWidth={10}
              strokeDasharray={seg.estimatedConnector ? '16 10' : undefined}
            />
          ))}
          {snapshot.activeMapDestination && (
            <circle
              cx={snapshot.activeMapDestination.u}
              cy={snapshot.activeMapDestination.v}
              r={18}
              fill="#ef4444"
            />
          )}
          {snapshot.calibration.verified &&
            snapshot.livePlayers.map((p) => (
              <circle key={p.username} cx={1024} cy={1024} r={12} fill="#22c55e" />
            ))}
        </svg>
      </div>

      {snapshot.activeMapDestination && (
        <span className="lc-status-code lc-status-code-ok">
          Destination: {snapshot.activeMapDestination.label}
        </span>
      )}
      {route?.hasEstimatedConnectors && (
        <span className="lc-status-code lc-status-code-warn">Estimated connector</span>
      )}
      <div className="lc-mdt-muted">{ROUTE_HONESTY_DISCLAIMER}</div>
    </div>
  );
}
