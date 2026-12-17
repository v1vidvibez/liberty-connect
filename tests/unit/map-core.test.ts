import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MapGuideSchema,
  ROUTE_HONESTY_DISCLAIMER,
  applyTelemetryTick,
  applyUserPan,
  applyUserZoom,
  computeRoute,
  createCameraState,
  evaluateReroute,
  loadPersistedCalibration,
  mapToWorld,
  matchGuideAnchor,
  recenterCamera,
  searchGuide,
  solveAutoCalibration,
  worldToMap,
  type CalibrationAnchor,
  type MapGuide,
} from '@liberty-connect/map-core';

function loadStarterGuide(): MapGuide {
  const guidePath = path.resolve(process.cwd(), 'assets/map/starter-guide.json');
  const raw = JSON.parse(fs.readFileSync(guidePath, 'utf8'));
  return MapGuideSchema.parse(raw);
}

// True similarity transform with handedness = 1:
// u = a*x - b*z + tu, v = b*x + a*z + tv
function makeWorldFromMap(
  u: number,
  v: number,
  params = { a: 0.05, b: 0.008, tu: 1024, tv: 1024 },
): { x: number; z: number } {
  const denom = params.a * params.a + params.b * params.b;
  const du = u - params.tu;
  const dv = v - params.tv;
  return {
    x: (params.a * du + params.b * dv) / denom,
    z: (-params.b * du + params.a * dv) / denom,
  };
}

describe('Map Guide, Full Coordinate Span & Anchor Matching', () => {
  it('validates bundled starter-guide.json against MapGuideSchema', () => {
    const guide = loadStarterGuide();
    expect(guide.width).toBe(2048);
    expect(guide.expectedHandedness).toBe(1);
    expect(guide.anchorEntries.length).toBeGreaterThanOrEqual(10);
  });

  it('matches only unique (street, postal) pairs and rejects street-only, postal-only, and ambiguous anchors', () => {
    const baseGuide = loadStarterGuide();
    const guideWithDuplicate: MapGuide = {
      ...baseGuide,
      anchorEntries: [
        ...baseGuide.anchorEntries,
        { street: 'Ambiguous Road', postal: '999', map: { u: 200, v: 200 } },
        { street: 'Ambiguous Road', postal: '999', map: { u: 800, v: 800 } },
      ],
    };

    const valid = matchGuideAnchor(guideWithDuplicate, '  liberty boulevard ', '101');
    expect(valid.ok).toBe(true);

    expect(matchGuideAnchor(guideWithDuplicate, 'Liberty Boulevard', '')).toEqual({
      ok: false,
      reason: 'missing_street_or_postal',
    });
    expect(matchGuideAnchor(guideWithDuplicate, null, '101')).toEqual({
      ok: false,
      reason: 'missing_street_or_postal',
    });
    expect(matchGuideAnchor(guideWithDuplicate, 'Unknown St', '101')).toEqual({
      ok: false,
      reason: 'no_match',
    });
    expect(matchGuideAnchor(guideWithDuplicate, 'Ambiguous Road', '999')).toEqual({
      ok: false,
      reason: 'ambiguous_anchor',
    });
  });

  it('preserves full world coordinate span well beyond +/-3600 without clamping', () => {
    const guide = loadStarterGuide();
    const params = { a: 0.04, b: 0.0, tu: 1024, tv: 1024 };
    const pts = [
      { street: 'S1', postal: '1', map: { u: 224, v: 224 } }, // x = -20000, z = -20000
      { street: 'S2', postal: '2', map: { u: 1824, v: 224 } }, // x = +20000, z = -20000
      { street: 'S3', postal: '3', map: { u: 1024, v: 1824 } }, // x = 0, z = +20000
    ];
    const anchors: CalibrationAnchor[] = pts.map((p, idx) => ({
      ...p,
      world: makeWorldFromMap(p.map.u, p.map.v, params),
      observedAt: 1_700_000_000_000 + idx,
    }));

    const solved = solveAutoCalibration(anchors, guide, { verifiedAt: 1_700_000_000_100 });
    expect(solved.ok).toBe(true);
    if (!solved.ok) return;

    const extremeWorld = { x: -24500, z: 31200 };
    const mapped = worldToMap(solved.calibration, extremeWorld);
    const roundTrip = mapToWorld(solved.calibration, mapped);
    expect(roundTrip.x).toBeCloseTo(extremeWorld.x, 6);
    expect(roundTrip.z).toBeCloseTo(extremeWorld.z, 6);
  });
});

describe('Automatic Least-Squares Calibration Rejection & Acceptance Gates', () => {
  const guide = loadStarterGuide();

  it('rejects <3 anchors, duplicate anchors, insufficient spread, collinear points, mirror handedness, implausible scale, and bad residuals', () => {
    const a1: CalibrationAnchor = {
      street: 'A',
      postal: '1',
      map: { u: 400, v: 400 },
      world: makeWorldFromMap(400, 400),
      observedAt: 1000,
    };
    const a2: CalibrationAnchor = {
      street: 'B',
      postal: '2',
      map: { u: 1600, v: 400 },
      world: makeWorldFromMap(1600, 400),
      observedAt: 1001,
    };
    const a3: CalibrationAnchor = {
      street: 'C',
      postal: '3',
      map: { u: 1000, v: 1600 },
      world: makeWorldFromMap(1000, 1600),
      observedAt: 1002,
    };

    // < 3 anchors
    expect(solveAutoCalibration([a1, a2], guide)).toMatchObject({
      ok: false,
      reason: 'insufficient_anchors',
    });

    // Duplicate keys / proximity collapse to < 3
    expect(solveAutoCalibration([a1, a2, { ...a1 }], guide)).toMatchObject({
      ok: false,
      reason: 'insufficient_anchors',
    });

    // Insufficient spread
    const tight = [
      { street: 'T1', postal: '1', map: { u: 500, v: 500 }, world: makeWorldFromMap(500, 500), observedAt: 1 },
      { street: 'T2', postal: '2', map: { u: 550, v: 500 }, world: makeWorldFromMap(550, 500), observedAt: 2 },
      { street: 'T3', postal: '3', map: { u: 525, v: 540 }, world: makeWorldFromMap(525, 540), observedAt: 3 },
    ];
    expect(solveAutoCalibration(tight, guide)).toMatchObject({
      ok: false,
      reason: 'insufficient_spread',
    });

    // Collinear points
    const collinear = [
      { street: 'L1', postal: '1', map: { u: 300, v: 300 }, world: makeWorldFromMap(300, 300), observedAt: 1 },
      { street: 'L2', postal: '2', map: { u: 900, v: 900 }, world: makeWorldFromMap(900, 900), observedAt: 2 },
      { street: 'L3', postal: '3', map: { u: 1500, v: 1500 }, world: makeWorldFromMap(1500, 1500), observedAt: 3 },
    ];
    expect(solveAutoCalibration(collinear, guide)).toMatchObject({
      ok: false,
      reason: 'collinear_anchors',
    });

    // Mirrored / reflected handedness (negate z relative to expectedHandedness=1)
    const mirrored: CalibrationAnchor[] = [a1, a2, a3].map((a) => ({
      ...a,
      world: { x: a.world.x, z: -a.world.z },
    }));
    expect(solveAutoCalibration(mirrored, guide)).toMatchObject({
      ok: false,
      reason: 'unexpected_handedness',
    });

    // Implausible scale (huge world span -> scale below plausible min 0.01)
    const badScale: CalibrationAnchor[] = [a1, a2, a3].map((a) => ({
      ...a,
      world: { x: a.world.x * 100, z: a.world.z * 100 },
    }));
    expect(solveAutoCalibration(badScale, guide)).toMatchObject({
      ok: false,
      reason: 'implausible_scale',
    });

    // Outlier / excessive residual
    const outlier: CalibrationAnchor[] = [
      a1,
      a2,
      a3,
      {
        street: 'D',
        postal: '4',
        map: { u: 1600, v: 1600 },
        world: { x: makeWorldFromMap(1600, 1600).x + 900, z: makeWorldFromMap(1600, 1600).z },
        observedAt: 1003,
      },
    ];
    const outlierRes = solveAutoCalibration(outlier, guide);
    expect(outlierRes.ok).toBe(false);
    if (!outlierRes.ok) {
      expect(['rms_exceeded', 'max_residual_exceeded']).toContain(outlierRes.reason);
    }
  });

  it('accepts valid 3+ well-spread anchors with mild noise and refuses legacy manual calibration', () => {
    const rawPts = [
      { street: 'Liberty Boulevard', postal: '101', map: { u: 520, v: 960 } },
      { street: 'County Line Road', postal: '402', map: { u: 1520, v: 560 } },
      { street: 'Valley Parkway', postal: '308', map: { u: 1640, v: 1440 } },
      { street: 'Industrial Way', postal: '128', map: { u: 760, v: 1560 } },
    ];
    const anchors: CalibrationAnchor[] = rawPts.map((pt, idx) => ({
      street: pt.street,
      postal: pt.postal,
      map: { u: pt.map.u + (idx % 2 === 0 ? 1.5 : -1.5), v: pt.map.v + (idx % 2 === 0 ? -1 : 1) },
      world: makeWorldFromMap(pt.map.u, pt.map.v),
      observedAt: 1_700_000_000_000 + idx,
    }));

    const solved = solveAutoCalibration(anchors, guide, { verifiedAt: 1_700_000_001_000 });
    expect(solved.ok).toBe(true);
    if (!solved.ok) return;

    expect(solved.calibration.source).toBe('auto-anchor');
    expect(solved.calibration.sampleCount).toBe(4);
    expect(solved.calibration.rmsResidualPx).toBeLessThan(3);

    expect(loadPersistedCalibration(solved.calibration, guide)).not.toBeNull();
    expect(
      loadPersistedCalibration({ source: 'manual', offsetX: 100, offsetZ: -50, scale: 0.05 }, guide),
    ).toBeNull();
  });
});

describe('Map Search, A* Routing & Camera State Machine', () => {
  const guide = loadStarterGuide();

  it('searches landmarks/postals and computes A* routes with Estimated connector labels & reroute triggers', () => {
    const hits = searchGuide(guide, 'Sheriff');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.label).toContain('Sheriff');

    // Off-graph start and end points trigger explicit Estimated connector segments
    const route = computeRoute(guide, { u: 300, v: 1080 }, { u: 1850, v: 1320 });
    expect(route.segments.length).toBeGreaterThanOrEqual(3);
    expect(route.hasEstimatedConnectors).toBe(true);
    expect(route.segments.some((s) => s.estimatedConnector && s.roadName === 'Estimated connector')).toBe(
      true,
    );
    expect(route.disclaimer).toBe(ROUTE_HONESTY_DISCLAIMER);

    const tick1 = evaluateReroute(route, { u: 100, v: 100 }, 0);
    expect(tick1.shouldReroute).toBe(false);
    expect(tick1.nextOffRouteTicks).toBe(1);

    const tick2 = evaluateReroute(route, { u: 100, v: 100 }, tick1.nextOffRouteTicks);
    expect(tick2.shouldReroute).toBe(true);
  });

  it('enforces manual vs follow camera state machine without hijacking user zoom or pan', () => {
    let cam = createCameraState({ u: 500, v: 500 }, 1.2);
    expect(cam.mode).toBe('follow');

    // Follow smoothly moves toward live position while preserving zoom
    cam = applyTelemetryTick(cam, { u: 700, v: 700 }, 180);
    expect(cam.center.u).toBeGreaterThan(500);
    expect(cam.center.u).toBeLessThan(700);
    expect(cam.zoom).toBe(1.2);

    // User pan switches immediately to manual
    cam = applyUserPan(cam, -120, 80);
    expect(cam.mode).toBe('manual');
    const pannedCenter = { ...cam.center };

    // User zoom keeps manual mode
    cam = applyUserZoom(cam, 2.5);
    expect(cam.mode).toBe('manual');
    expect(cam.zoom).toBe(2.5);

    // Repeated live telemetry pushes NEVER reset zoom or center in manual mode
    for (let i = 0; i < 10; i += 1) {
      cam = applyTelemetryTick(cam, { u: 1800, v: 1800 }, 200);
    }
    expect(cam.mode).toBe('manual');
    expect(cam.center).toEqual(pannedCenter);
    expect(cam.zoom).toBe(2.5);

    // Recenter button returns to follow
    cam = recenterCamera(cam, { u: 1800, v: 1800 });
    expect(cam.mode).toBe('follow');
    expect(cam.center).toEqual({ u: 1800, v: 1800 });
    expect(cam.zoom).toBe(2.5);
  });
});
