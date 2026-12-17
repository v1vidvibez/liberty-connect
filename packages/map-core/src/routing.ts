import type { MapGuide, MapPixel, RoadEdge, RoadNode } from './types.js';

export interface GuideSearchHit {
  kind: 'landmark' | 'postal' | 'street' | 'intersection';
  label: string;
  subtitle: string;
  map: MapPixel;
}

export function searchGuide(guide: MapGuide, rawQuery: string, limit: number = 12): GuideSearchHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const hits: Array<{ score: number; hit: GuideSearchHit }> = [];

  for (const lm of guide.landmarks) {
    const nameL = lm.name.toLowerCase();
    const postalL = (lm.postal ?? '').toLowerCase();
    const streetL = (lm.street ?? '').toLowerCase();
    if (nameL.includes(q) || postalL === q || streetL.includes(q)) {
      const score = nameL.startsWith(q) ? 100 : 70;
      hits.push({
        score,
        hit: {
          kind: 'landmark',
          label: lm.name,
          subtitle: [lm.category, lm.street, lm.postal ? `Postal ${lm.postal}` : null]
            .filter(Boolean)
            .join(' • '),
          map: lm.map,
        },
      });
    }
  }

  for (const anchor of guide.anchorEntries) {
    const streetL = anchor.street.toLowerCase();
    const postalL = anchor.postal.toLowerCase();
    const combo = `${streetL} ${postalL}`;
    if (postalL === q) {
      hits.push({
        score: 95,
        hit: {
          kind: 'postal',
          label: `Postal ${anchor.postal}`,
          subtitle: anchor.street,
          map: anchor.map,
        },
      });
    } else if (streetL.includes(q) || combo.includes(q)) {
      hits.push({
        score: streetL.startsWith(q) ? 80 : 60,
        hit: {
          kind: 'intersection',
          label: `${anchor.street} (${anchor.postal})`,
          subtitle: 'Road/Postal Guide Anchor',
          map: anchor.map,
        },
      });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.hit.label.localeCompare(b.hit.label));
  return hits.slice(0, limit).map((x) => x.hit);
}

export interface RouteSegment {
  from: MapPixel;
  to: MapPixel;
  roadName: string;
  estimatedConnector: boolean;
  distancePx: number;
}

export interface RouteStep {
  instruction: string;
  roadName: string;
  distancePx: number;
  estimatedConnector: boolean;
}

export interface ComputedRoute {
  segments: RouteSegment[];
  steps: RouteStep[];
  totalDistancePx: number;
  hasEstimatedConnectors: boolean;
  disclaimer: string;
}

export const ROUTE_HONESTY_DISCLAIMER =
  'Route geometry and ETAs derive from a bundled local guide that may be incomplete or stale.';

interface GraphAdj {
  to: string;
  roadName: string;
  distancePx: number;
  cost: number;
}

function distPx(a: MapPixel, b: MapPixel): number {
  return Math.hypot(a.u - b.u, a.v - b.v);
}

function findNearestNode(nodes: readonly RoadNode[], target: MapPixel): { node: RoadNode; dist: number } | null {
  let best: RoadNode | null = null;
  let bestDist = Infinity;
  for (const node of nodes) {
    const d = distPx(node.map, target);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best ? { node: best, dist: bestDist } : null;
}

function turnInstruction(prev: RouteSegment, next: RouteSegment): string {
  const v1u = prev.to.u - prev.from.u;
  const v1v = prev.to.v - prev.from.v;
  const v2u = next.to.u - next.from.u;
  const v2v = next.to.v - next.from.v;
  const a1 = Math.atan2(v1v, v1u);
  const a2 = Math.atan2(v2v, v2u);
  let delta = ((a2 - a1) * 180) / Math.PI;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;

  if (next.estimatedConnector) {
    return 'Continue via Estimated connector';
  }
  // Map image Y/V increases downward, so positive delta is clockwise (Right), negative is Left
  const abs = Math.abs(delta);
  if (abs < 22) return `Continue on ${next.roadName}`;
  if (abs < 60) return delta > 0 ? `Slight right onto ${next.roadName}` : `Slight left onto ${next.roadName}`;
  if (abs < 130) return delta > 0 ? `Turn right onto ${next.roadName}` : `Turn left onto ${next.roadName}`;
  if (abs < 165) return delta > 0 ? `Sharp right onto ${next.roadName}` : `Sharp left onto ${next.roadName}`;
  return `Make a U-turn onto ${next.roadName}`;
}

export function computeRoute(
  guide: MapGuide,
  start: MapPixel,
  end: MapPixel,
  options: { offGraphThresholdPx?: number } = {},
): ComputedRoute {
  const offGraphThresholdPx = options.offGraphThresholdPx ?? 4;
  const { nodes, edges } = guide.roadGraph;

  const startNearest = findNearestNode(nodes, start);
  const endNearest = findNearestNode(nodes, end);

  if (!startNearest || !endNearest || edges.length === 0) {
    const d = distPx(start, end);
    const seg: RouteSegment = {
      from: start,
      to: end,
      roadName: 'Estimated connector',
      estimatedConnector: true,
      distancePx: d,
    };
    return {
      segments: d > 0 ? [seg] : [],
      steps: [
        {
          instruction: 'Proceed directly via Estimated connector to destination',
          roadName: 'Estimated connector',
          distancePx: d,
          estimatedConnector: true,
        },
      ],
      totalDistancePx: d,
      hasEstimatedConnectors: true,
      disclaimer: ROUTE_HONESTY_DISCLAIMER,
    };
  }

  const nodeById = new Map<string, RoadNode>(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, GraphAdj[]>();
  const addEdge = (fromNode: RoadNode, toNode: RoadNode, edge: RoadEdge) => {
    const d = distPx(fromNode.map, toNode.map);
    const list = adj.get(fromNode.id) ?? [];
    list.push({
      to: toNode.id,
      roadName: edge.roadName,
      distancePx: d,
      cost: d / edge.speedWeight,
    });
    adj.set(fromNode.id, list);
  };

  for (const edge of edges) {
    const fromN = nodeById.get(edge.from);
    const toN = nodeById.get(edge.to);
    if (!fromN || !toN) continue;
    addEdge(fromN, toN, edge);
    if (edge.bidirectional) {
      addEdge(toN, fromN, edge);
    }
  }

  // A* from startNearest.node.id to endNearest.node.id
  const open = new Set<string>([startNearest.node.id]);
  const cameFrom = new Map<string, { prevId: string; edge: GraphAdj }>();
  const gScore = new Map<string, number>([[startNearest.node.id, 0]]);
  const fScore = new Map<string, number>([
    [startNearest.node.id, distPx(startNearest.node.map, endNearest.node.map)],
  ]);

  let reached = false;
  while (open.size > 0) {
    let currentId: string | null = null;
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        currentId = id;
      }
    }
    if (!currentId) break;
    if (currentId === endNearest.node.id) {
      reached = true;
      break;
    }
    open.delete(currentId);

    const currentG = gScore.get(currentId) ?? Infinity;
    for (const neighbor of adj.get(currentId) ?? []) {
      const tentativeG = currentG + neighbor.cost;
      if (tentativeG < (gScore.get(neighbor.to) ?? Infinity)) {
        cameFrom.set(neighbor.to, { prevId: currentId, edge: neighbor });
        gScore.set(neighbor.to, tentativeG);
        const toNode = nodeById.get(neighbor.to)!;
        fScore.set(neighbor.to, tentativeG + distPx(toNode.map, endNearest.node.map));
        open.add(neighbor.to);
      }
    }
  }

  const segments: RouteSegment[] = [];

  if (startNearest.dist > offGraphThresholdPx) {
    segments.push({
      from: start,
      to: startNearest.node.map,
      roadName: 'Estimated connector',
      estimatedConnector: true,
      distancePx: startNearest.dist,
    });
  }

  if (reached) {
    const graphSegs: RouteSegment[] = [];
    let cur = endNearest.node.id;
    while (cameFrom.has(cur)) {
      const step = cameFrom.get(cur)!;
      const fromN = nodeById.get(step.prevId)!;
      const toN = nodeById.get(cur)!;
      graphSegs.unshift({
        from: fromN.map,
        to: toN.map,
        roadName: step.edge.roadName,
        estimatedConnector: false,
        distancePx: step.edge.distancePx,
      });
      cur = step.prevId;
    }
    segments.push(...graphSegs);
  } else {
    const fallbackDist = distPx(startNearest.node.map, endNearest.node.map);
    if (fallbackDist > 0) {
      segments.push({
        from: startNearest.node.map,
        to: endNearest.node.map,
        roadName: 'Estimated connector',
        estimatedConnector: true,
        distancePx: fallbackDist,
      });
    }
  }

  if (endNearest.dist > offGraphThresholdPx) {
    segments.push({
      from: endNearest.node.map,
      to: end,
      roadName: 'Estimated connector',
      estimatedConnector: true,
      distancePx: endNearest.dist,
    });
  }

  const steps: RouteStep[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const prev = i > 0 ? segments[i - 1] : undefined;
    const instruction = prev
      ? turnInstruction(prev, seg)
      : seg.estimatedConnector
        ? 'Depart via Estimated connector'
        : `Head along ${seg.roadName}`;
    steps.push({
      instruction,
      roadName: seg.roadName,
      distancePx: seg.distancePx,
      estimatedConnector: seg.estimatedConnector,
    });
  }
  steps.push({
    instruction: 'Arrive at destination',
    roadName: segments[segments.length - 1]?.roadName ?? 'Destination',
    distancePx: 0,
    estimatedConnector: false,
  });

  const totalDistancePx = segments.reduce((acc, s) => acc + s.distancePx, 0);
  const hasEstimatedConnectors = segments.some((s) => s.estimatedConnector);

  return {
    segments,
    steps,
    totalDistancePx,
    hasEstimatedConnectors,
    disclaimer: ROUTE_HONESTY_DISCLAIMER,
  };
}

function pointToSegmentDistance(p: MapPixel, a: MapPixel, b: MapPixel): number {
  const abU = b.u - a.u;
  const abV = b.v - a.v;
  const lenSq = abU * abU + abV * abV;
  if (lenSq <= 1e-9) {
    return distPx(p, a);
  }
  const t = Math.max(0, Math.min(1, ((p.u - a.u) * abU + (p.v - a.v) * abV) / lenSq));
  return Math.hypot(p.u - (a.u + t * abU), p.v - (a.v + t * abV));
}

export function evaluateReroute(
  route: ComputedRoute,
  livePos: MapPixel,
  consecutiveOffRouteTicks: number,
  options: { deviationThresholdPx?: number; requiredConsecutiveTicks?: number } = {},
): { shouldReroute: boolean; nextOffRouteTicks: number; distanceFromRoutePx: number } {
  const deviationThresholdPx = options.deviationThresholdPx ?? 40;
  const requiredTicks = options.requiredConsecutiveTicks ?? 2;

  let minDist = Infinity;
  for (const seg of route.segments) {
    const d = pointToSegmentDistance(livePos, seg.from, seg.to);
    if (d < minDist) minDist = d;
  }

  if (minDist > deviationThresholdPx) {
    const nextTicks = consecutiveOffRouteTicks + 1;
    return {
      shouldReroute: nextTicks >= requiredTicks,
      nextOffRouteTicks: nextTicks,
      distanceFromRoutePx: minDist,
    };
  }

  return {
    shouldReroute: false,
    nextOffRouteTicks: 0,
    distanceFromRoutePx: minDist,
  };
}
