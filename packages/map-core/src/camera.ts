import type { MapPixel } from './types.js';

export type CameraMode = 'follow' | 'manual';

export interface CameraState {
  mode: CameraMode;
  center: MapPixel;
  zoom: number;
  minZoom: number;
  maxZoom: number;
}

export function createCameraState(
  initialCenter: MapPixel,
  initialZoom: number = 1,
  limits: { minZoom?: number; maxZoom?: number } = {},
): CameraState {
  const minZoom = limits.minZoom ?? 0.35;
  const maxZoom = limits.maxZoom ?? 4;
  return {
    mode: 'follow',
    center: { ...initialCenter },
    zoom: Math.max(minZoom, Math.min(maxZoom, initialZoom)),
    minZoom,
    maxZoom,
  };
}

/**
 * Any user pan immediately transitions the camera to 'manual' mode.
 */
export function applyUserPan(state: CameraState, deltaU: number, deltaV: number): CameraState {
  return {
    ...state,
    mode: 'manual',
    center: {
      u: state.center.u + deltaU,
      v: state.center.v + deltaV,
    },
  };
}

/**
 * Any user zoom immediately transitions the camera to 'manual' mode.
 */
export function applyUserZoom(
  state: CameraState,
  nextZoom: number,
  focalMapPoint?: MapPixel,
): CameraState {
  const clampedZoom = Math.max(state.minZoom, Math.min(state.maxZoom, nextZoom));
  if (!focalMapPoint || clampedZoom === state.zoom) {
    return {
      ...state,
      mode: 'manual',
      zoom: clampedZoom,
    };
  }
  const ratio = state.zoom / clampedZoom;
  return {
    ...state,
    mode: 'manual',
    zoom: clampedZoom,
    center: {
      u: focalMapPoint.u + (state.center.u - focalMapPoint.u) * ratio,
      v: focalMapPoint.v + (state.center.v - focalMapPoint.v) * ratio,
    },
  };
}

/**
 * Incoming live telemetry ticks in 'manual' mode NEVER modify zoom or center.
 * In 'follow' mode, smoothly interpolates center toward livePos while keeping zoom constant.
 */
export function applyTelemetryTick(
  state: CameraState,
  livePos: MapPixel,
  dtMs: number,
  smoothingTauMs: number = 180,
): CameraState {
  if (state.mode === 'manual') {
    return state;
  }
  const alpha = 1 - Math.exp(-Math.max(0, dtMs) / Math.max(1, smoothingTauMs));
  return {
    ...state,
    center: {
      u: state.center.u + (livePos.u - state.center.u) * alpha,
      v: state.center.v + (livePos.v - state.center.v) * alpha,
    },
  };
}

/**
 * Explicit user action via Recenter button to return to 'follow' mode.
 */
export function recenterCamera(state: CameraState, snapTo?: MapPixel): CameraState {
  return {
    ...state,
    mode: 'follow',
    center: snapTo ? { ...snapTo } : { ...state.center },
  };
}
