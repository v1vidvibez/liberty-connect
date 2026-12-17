import type { CalibrationAnchor, GuideAnchorEntry, MapGuide, WorldCoord } from './types.js';

export function normalizeStreet(street: string): string {
  return street.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizePostal(postal: string): string {
  return postal.trim().toLowerCase();
}

export type AnchorMatchResult =
  | { ok: true; entry: GuideAnchorEntry }
  | { ok: false; reason: 'missing_street_or_postal' | 'no_match' | 'ambiguous_anchor' };

/**
 * Matches live official (street, postal) telemetry against the bundled guide ONLY when
 * both street and postal are present and resolve to a single unambiguous coordinate.
 */
export function matchGuideAnchor(
  guide: MapGuide,
  street: string | null | undefined,
  postal: string | null | undefined,
): AnchorMatchResult {
  const normStreet = street ? normalizeStreet(street) : '';
  const normPostal = postal ? normalizePostal(postal) : '';

  if (!normStreet || !normPostal) {
    return { ok: false, reason: 'missing_street_or_postal' };
  }

  const matches = guide.anchorEntries.filter(
    (entry) =>
      normalizeStreet(entry.street) === normStreet && normalizePostal(entry.postal) === normPostal,
  );

  if (matches.length === 0) {
    return { ok: false, reason: 'no_match' };
  }
  if (matches.length > 1) {
    return { ok: false, reason: 'ambiguous_anchor' };
  }

  return { ok: true, entry: matches[0]! };
}

function worldDistance(a: WorldCoord, b: WorldCoord): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Deduplicates anchors by normalized (street, postal) key and minimum world separation.
 */
export function deduplicateAnchors(
  anchors: readonly CalibrationAnchor[],
  minWorldSeparation: number = 50,
): CalibrationAnchor[] {
  const kept: CalibrationAnchor[] = [];
  const seenKeys = new Set<string>();

  for (const anchor of anchors) {
    const key = `${normalizeStreet(anchor.street)}::${normalizePostal(anchor.postal)}`;
    if (seenKeys.has(key)) {
      continue;
    }
    const tooClose = kept.some((other) => worldDistance(other.world, anchor.world) < minWorldSeparation);
    if (tooClose) {
      continue;
    }
    seenKeys.add(key);
    kept.push(anchor);
  }

  return kept;
}
