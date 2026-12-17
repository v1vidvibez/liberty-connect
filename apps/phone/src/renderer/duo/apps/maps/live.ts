import { computeRoute, searchGuide } from '@liberty-connect/map-core'
import { LIBERTY_GUIDE, type Place } from './data.ts'

export const MODES = {
  drive: 'car',
  bike: 'bike',
  walk: 'walk'
} as const
export type TravelMode = keyof typeof MODES

export const MODE_LABEL: Record<TravelMode, string> = { drive: 'Drive', bike: 'Bike', walk: 'Walk' }

export type Step = {
  text: string
  icon: string
  distance: number
  lat: number
  lon: number
}

export type Route = {
  distance: number
  duration: number
  pts: [number, number][]
  steps: Step[]
  via: string
}

/** Local search over bundled Liberty County landmarks, streets, and postals (no network). */
export async function search(q: string): Promise<Place[]> {
  const hits = searchGuide(LIBERTY_GUIDE, q, 12)
  return hits.map((hit, i) => ({
    id: `guide-${i}-${hit.label}`,
    name: hit.label,
    kind: hit.kind,
    category: 'landmark',
    lat: hit.map.v,
    lon: hit.map.u,
    address: [hit.subtitle, 'Liberty County']
  }))
}

/** Nearest landmark / street reverse lookup in Liberty County coordinates (no network). */
export async function reverse(lat: number, lon: number): Promise<Place | null> {
  let best: (typeof LIBERTY_GUIDE.landmarks)[number] | null = null
  let bestDist = Infinity
  for (const lm of LIBERTY_GUIDE.landmarks) {
    const d = Math.hypot(lm.map.u - lon, lm.map.v - lat)
    if (d < bestDist) {
      bestDist = d
      best = lm
    }
  }
  if (!best) return null
  return {
    id: `near-${best.id}`,
    name: `Near ${best.name}`,
    kind: best.category,
    category: 'address',
    lat,
    lon,
    address: [best.street ?? 'County Road', best.postal ? `Postal ${best.postal}` : '', 'Liberty County'].filter(Boolean)
  }
}

/** Offline A* route calculation using Liberty County road graph in @liberty-connect/map-core. */
export async function routes(
  mode: TravelMode,
  from: { lat: number; lon: number },
  to: { lat: number; lon: number }
): Promise<Route[]> {
  const computed = computeRoute(LIBERTY_GUIDE, { u: from.lon, v: from.lat }, { u: to.lon, v: to.lat })
  const pts: [number, number][] = computed.segments.length
    ? [[computed.segments[0]!.from.v, computed.segments[0]!.from.u], ...computed.segments.map((s) => [s.to.v, s.to.u] as [number, number])]
    : [
        [from.lat, from.lon],
        [to.lat, to.lon]
      ]

  const speedMps = mode === 'walk' ? 2.5 : mode === 'bike' ? 6 : 16
  const distanceMeters = Math.max(50, Math.round(computed.totalDistancePx * 1.25))
  const duration = Math.max(30, Math.round(distanceMeters / speedMps))

  const steps: Step[] = computed.steps.map((s, idx) => {
    const seg = computed.segments[idx] ?? computed.segments[0]
    return {
      text: s.instruction,
      icon: s.instruction.toLowerCase().includes('left')
        ? 'left'
        : s.instruction.toLowerCase().includes('right')
          ? 'right'
          : 'up',
      distance: Math.round(s.distancePx * 1.25),
      lat: seg ? seg.from.v : from.lat,
      lon: seg ? seg.from.u : from.lon
    }
  })

  return [
    {
      distance: distanceMeters,
      duration,
      pts,
      steps,
      via: computed.segments.find((s) => !s.estimatedConnector)?.roadName ?? 'County Route'
    }
  ]
}

export const formatMin = (s: number) => {
  const m = Math.max(1, Math.round(s / 60))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`
}

export const formatLength = (m: number) =>
  m >= 995 ? `${(m / 1000).toFixed(m >= 9950 ? 0 : 1)} km` : `${Math.round(m / 10) * 10} m`

export const arrival = (duration: number) =>
  new Date(Date.now() + duration * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
