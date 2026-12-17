import { deduplicateAnchors } from './anchors.js';
import {
  VerifiedCalibrationSchema,
  type CalibrationAnchor,
  type MapGuide,
  type MapPixel,
  type VerifiedCalibration,
  type WorldCoord,
} from './types.js';

export interface CalibrationSolverOptions {
  minAnchors?: number;
  minWorldSeparation?: number;
  minMapSpanFraction?: number;
  maxConditionRatio?: number;
  maxRmsResidualPx?: number;
  maxSingleResidualPx?: number;
  verifiedAt?: number;
}

export type CalibrationRejectionReason =
  | 'insufficient_anchors'
  | 'insufficient_spread'
  | 'collinear_anchors'
  | 'unexpected_handedness'
  | 'implausible_scale'
  | 'rms_exceeded'
  | 'max_residual_exceeded';

export type CalibrationSolveResult =
  | { ok: true; calibration: VerifiedCalibration }
  | { ok: false; reason: CalibrationRejectionReason; detail: string };

const DEFAULT_SOLVER_OPTIONS = {
  minAnchors: 3,
  minWorldSeparation: 50,
  minMapSpanFraction: 0.12,
  maxConditionRatio: 25,
  maxRmsResidualPx: 8,
  maxSingleResidualPx: 14,
};

export function worldToMap(calibration: VerifiedCalibration, world: WorldCoord): MapPixel {
  const { a, b, tu, tv } = calibration.params;
  if (calibration.handedness === 1) {
    return {
      u: a * world.x - b * world.z + tu,
      v: b * world.x + a * world.z + tv,
    };
  }
  return {
    u: a * world.x + b * world.z + tu,
    v: b * world.x - a * world.z + tv,
  };
}

export function mapToWorld(calibration: VerifiedCalibration, map: MapPixel): WorldCoord {
  const { a, b, tu, tv } = calibration.params;
  const denom = a * a + b * b;
  const du = map.u - tu;
  const dv = map.v - tv;
  if (calibration.handedness === 1) {
    return {
      x: (a * du + b * dv) / denom,
      z: (-b * du + a * dv) / denom,
    };
  }
  return {
    x: (a * du + b * dv) / denom,
    z: (b * du - a * dv) / denom,
  };
}

export function solveAutoCalibration(
  rawAnchors: readonly CalibrationAnchor[],
  guide: MapGuide,
  options: CalibrationSolverOptions = {},
): CalibrationSolveResult {
  const minAnchors = options.minAnchors ?? DEFAULT_SOLVER_OPTIONS.minAnchors;
  const minWorldSeparation =
    options.minWorldSeparation ?? DEFAULT_SOLVER_OPTIONS.minWorldSeparation;
  const minMapSpanFraction =
    options.minMapSpanFraction ?? DEFAULT_SOLVER_OPTIONS.minMapSpanFraction;
  const maxConditionRatio = options.maxConditionRatio ?? DEFAULT_SOLVER_OPTIONS.maxConditionRatio;
  const maxRmsResidualPx = options.maxRmsResidualPx ?? DEFAULT_SOLVER_OPTIONS.maxRmsResidualPx;
  const maxSingleResidualPx =
    options.maxSingleResidualPx ?? DEFAULT_SOLVER_OPTIONS.maxSingleResidualPx;

  const anchors = deduplicateAnchors(rawAnchors, minWorldSeparation);
  if (anchors.length < minAnchors) {
    return {
      ok: false,
      reason: 'insufficient_anchors',
      detail: `Need at least ${minAnchors} unique well-separated anchors; got ${anchors.length}.`,
    };
  }

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let sumX = 0;
  let sumZ = 0;
  let sumU = 0;
  let sumV = 0;

  for (const anchor of anchors) {
    minU = Math.min(minU, anchor.map.u);
    maxU = Math.max(maxU, anchor.map.u);
    minV = Math.min(minV, anchor.map.v);
    maxV = Math.max(maxV, anchor.map.v);
    sumX += anchor.world.x;
    sumZ += anchor.world.z;
    sumU += anchor.map.u;
    sumV += anchor.map.v;
  }

  const mapSpan = Math.hypot(maxU - minU, maxV - minV);
  const minRequiredSpan = minMapSpanFraction * Math.min(guide.width, guide.height);
  if (mapSpan < minRequiredSpan) {
    return {
      ok: false,
      reason: 'insufficient_spread',
      detail: `Map anchor span ${mapSpan.toFixed(1)}px is below required ${minRequiredSpan.toFixed(1)}px.`,
    };
  }

  const n = anchors.length;
  const meanX = sumX / n;
  const meanZ = sumZ / n;
  const meanU = sumU / n;
  const meanV = sumV / n;

  let sxx = 0;
  let szz = 0;
  let sxz = 0;
  let sdxdu = 0;
  let sdzdu = 0;
  let sdxdv = 0;
  let sdzdv = 0;

  for (const anchor of anchors) {
    const dx = anchor.world.x - meanX;
    const dz = anchor.world.z - meanZ;
    const du = anchor.map.u - meanU;
    const dv = anchor.map.v - meanV;
    sxx += dx * dx;
    szz += dz * dz;
    sxz += dx * dz;
    sdxdu += dx * du;
    sdzdu += dz * du;
    sdxdv += dx * dv;
    sdzdv += dz * dv;
  }

  const trace = sxx + szz;
  const disc = Math.hypot(sxx - szz, 2 * sxz);
  const lambda1 = 0.5 * (trace + disc);
  const lambda2 = 0.5 * (trace - disc);

  if (lambda1 <= 1e-9 || lambda2 <= 0 || lambda2 / lambda1 < 1 / (maxConditionRatio * maxConditionRatio)) {
    return {
      ok: false,
      reason: 'collinear_anchors',
      detail: 'Anchor geometry is collinear or poorly conditioned.',
    };
  }

  // Empirical affine handedness check to reject mirror/reflection fits
  const detA = sxx * szz - sxz * sxz;
  if (Math.abs(detA) <= 1e-12) {
    return {
      ok: false,
      reason: 'collinear_anchors',
      detail: 'Degenerate anchor covariance determinant.',
    };
  }

  const m11 = (szz * sdxdu - sxz * sdzdu) / detA;
  const m12 = (-sxz * sdxdu + sxx * sdzdu) / detA;
  const m21 = (szz * sdxdv - sxz * sdzdv) / detA;
  const m22 = (-sxz * sdxdv + sxx * sdzdv) / detA;
  const empiricalDet = m11 * m22 - m12 * m21;

  if (!Number.isFinite(empiricalDet) || Math.abs(empiricalDet) < 1e-12) {
    return {
      ok: false,
      reason: 'unexpected_handedness',
      detail: 'Degenerate affine determinant.',
    };
  }
  if (Math.sign(empiricalDet) !== guide.expectedHandedness) {
    return {
      ok: false,
      reason: 'unexpected_handedness',
      detail: `Rejected mirrored/reflected fit (expected handedness ${guide.expectedHandedness}, got ${Math.sign(empiricalDet)}).`,
    };
  }

  // Handedness-locked 2D similarity least-squares fit
  const denom = sxx + szz;
  let a: number;
  let b: number;
  let tu: number;
  let tv: number;

  if (guide.expectedHandedness === 1) {
    a = (sdxdu + sdzdv) / denom;
    b = (sdxdv - sdzdu) / denom;
    tu = meanU - (a * meanX - b * meanZ);
    tv = meanV - (b * meanX + a * meanZ);
  } else {
    a = (sdxdu - sdzdv) / denom;
    b = (sdzdu + sdxdv) / denom;
    tu = meanU - (a * meanX + b * meanZ);
    tv = meanV - (b * meanX - a * meanZ);
  }

  const scale = Math.hypot(a, b);
  if (
    !Number.isFinite(scale) ||
    scale < guide.plausibleScaleRange.min ||
    scale > guide.plausibleScaleRange.max
  ) {
    return {
      ok: false,
      reason: 'implausible_scale',
      detail: `Fitted scale ${scale.toFixed(6)} outside plausible range [${guide.plausibleScaleRange.min}, ${guide.plausibleScaleRange.max}].`,
    };
  }

  const candidate: VerifiedCalibration = {
    version: 1,
    source: 'auto-anchor',
    handedness: guide.expectedHandedness,
    params: { a, b, tu, tv },
    sampleCount: anchors.length,
    rmsResidualPx: 0,
    maxResidualPx: 0,
    scalePxPerWorld: scale,
    verifiedAt: options.verifiedAt ?? Date.now(),
  };

  let sumSqErr = 0;
  let maxErr = 0;
  for (const anchor of anchors) {
    const projected = worldToMap(candidate, anchor.world);
    const err = Math.hypot(projected.u - anchor.map.u, projected.v - anchor.map.v);
    sumSqErr += err * err;
    if (err > maxErr) maxErr = err;
  }

  const rmsErr = Math.sqrt(sumSqErr / anchors.length);
  if (rmsErr > maxRmsResidualPx) {
    return {
      ok: false,
      reason: 'rms_exceeded',
      detail: `RMS residual ${rmsErr.toFixed(2)}px exceeds tolerance ${maxRmsResidualPx}px.`,
    };
  }
  if (maxErr > maxSingleResidualPx) {
    return {
      ok: false,
      reason: 'max_residual_exceeded',
      detail: `Max anchor residual ${maxErr.toFixed(2)}px exceeds tolerance ${maxSingleResidualPx}px.`,
    };
  }

  return {
    ok: true,
    calibration: {
      ...candidate,
      rmsResidualPx: rmsErr,
      maxResidualPx: maxErr,
    },
  };
}

/**
 * Loads persisted calibration strictly, refusing legacy manual offsets or unverified data.
 */
export function loadPersistedCalibration(
  raw: unknown,
  guide: MapGuide,
  options: CalibrationSolverOptions = {},
): VerifiedCalibration | null {
  const parsed = VerifiedCalibrationSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const cal = parsed.data;
  if (cal.handedness !== guide.expectedHandedness) {
    return null;
  }
  const computedScale = Math.hypot(cal.params.a, cal.params.b);
  if (
    computedScale < guide.plausibleScaleRange.min ||
    computedScale > guide.plausibleScaleRange.max
  ) {
    return null;
  }
  const maxRms = options.maxRmsResidualPx ?? DEFAULT_SOLVER_OPTIONS.maxRmsResidualPx;
  const maxSingle = options.maxSingleResidualPx ?? DEFAULT_SOLVER_OPTIONS.maxSingleResidualPx;
  if (cal.rmsResidualPx > maxRms || cal.maxResidualPx > maxSingle) {
    return null;
  }
  return cal;
}
