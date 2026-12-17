import type { MapGuide } from '@liberty-connect/map-core'
import starterGuide from '../../../../../../../assets/map/starter-guide.json'

export const LIBERTY_GUIDE = starterGuide as unknown as MapGuide
export const MAP_SIZE = LIBERTY_GUIDE.width

export type Category =
  | 'transit'
  | 'rail'
  | 'medical'
  | 'food'
  | 'cafe'
  | 'shop'
  | 'park'
  | 'museum'
  | 'cinema'
  | 'landmark'
  | 'address'

export type Place = {
  id: string
  name: string
  kind: string
  category: Category
  /** Stored in Liberty County map coordinates: lat = v (0..2048), lon = u (0..2048). */
  lat: number
  lon: number
  address: string[]
  phone?: string
  site?: string
}

export type View = { lat: number; lon: number; z: number }

export const ME = { lat: 1080, lon: 420 }
export const HOME: View = { lat: 1024, lon: 1024, z: 13.4 }

export const MIN_LABEL_Z = 13.5

export const GLYPH = {
  transit: 'bus',
  rail: 'tram',
  medical: 'cross',
  food: 'fork',
  cafe: 'cup',
  shop: 'cart',
  park: 'leaf',
  museum: 'museum',
  cinema: 'film',
  landmark: 'pin',
  address: 'pin'
} as const satisfies Record<Category, string>

function categoryFor(raw: string): Category {
  const c = raw.toLowerCase()
  if (c.includes('hospital') || c.includes('fire') || c.includes('ems')) return 'medical'
  if (c.includes('park')) return 'park'
  if (c.includes('highway') || c.includes('utility') || c.includes('fuel')) return 'transit'
  if (c.includes('civic') || c.includes('law')) return 'museum'
  if (c.includes('commercial') || c.includes('residential')) return 'shop'
  return 'landmark'
}

export const PLACES: Place[] = LIBERTY_GUIDE.landmarks.map((lm) => ({
  id: lm.id,
  name: lm.name,
  kind: lm.category,
  category: categoryFor(lm.category),
  lat: lm.map.v,
  lon: lm.map.u,
  address: [lm.street ?? 'County Road', lm.postal ? `Postal ${lm.postal}` : '', 'Liberty County'].filter(Boolean)
}))

export const byId = (id: string) => PLACES.find((p) => p.id === id)

export const localMatches = (q: string) =>
  PLACES.filter((p) => `${p.name} ${p.kind} ${p.address.join(' ')}`.toLowerCase().includes(q))

export const samePlace = (a: Place, b: Place) =>
  a.name === b.name && Math.abs(a.lat - b.lat) + Math.abs(a.lon - b.lon) < 12

export const SUGGESTED = LIBERTY_GUIDE.landmarks[0]?.id ?? 'rcpd'

export type Recent = { p: Place; note: string }

export const RECENT: Recent[] = PLACES.slice(0, 3).map((p) => ({
  p,
  note: [p.address[0], p.address[1]].filter(Boolean).join(', ')
}))

export const TILE = 256
export const MIN_Z = 12
export const MAX_Z = 16.5

export type MapKind = 'explore' | 'satellite'

/** Flat local guide projection matching placeholder-map.svg (2048 x 2048). */
export const project = (lat: number, lon: number, z: number) => {
  const s = 2 ** (z - 14)
  return { x: lon * s, y: lat * s }
}

export const unproject = (x: number, y: number, z: number) => {
  const s = 2 ** (z - 14)
  return { lat: y / s, lon: x / s }
}

export const zoomAt = (
  view: View,
  dz: number,
  ax: number,
  ay: number,
  w: number,
  h: number,
  padX: number,
  padY: number
) => {
  const z = Math.min(MAX_Z, Math.max(MIN_Z, view.z + dz))
  if (z === view.z) return view
  const centre = project(view.lat, view.lon, view.z)
  const anchor = { x: centre.x - (w + padX) / 2 + ax, y: centre.y - (h - padY) / 2 + ay }
  const k = 2 ** (z - view.z)
  return {
    ...unproject(anchor.x * k - ax + (w + padX) / 2, anchor.y * k - ay + (h - padY) / 2, z),
    z
  }
}

export const fit = (pts: [number, number][], w: number, h: number, padX: number, padY: number): View => {
  const sx = Math.max(1, w - padX)
  const sy = Math.max(1, h - padY)
  for (let z = MAX_Z; z >= MIN_Z; z -= 0.5) {
    const ps = pts.map(([lat, lon]) => project(lat, lon, z))
    const lo = { x: Math.min(...ps.map((p) => p.x)), y: Math.min(...ps.map((p) => p.y)) }
    const hi = { x: Math.max(...ps.map((p) => p.x)), y: Math.max(...ps.map((p) => p.y)) }
    if ((hi.x - lo.x <= sx * 0.82 && hi.y - lo.y <= sy * 0.82) || z <= MIN_Z)
      return { ...unproject((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, z), z }
  }
  return HOME
}

export const scale = (_lat: number, z: number) => {
  const pxPerMeter = 2 ** (z - 14) * 0.8
  const barWidth = Math.max(36, Math.min(92, Math.round(pxPerMeter * 80)))
  const meters = Math.round(barWidth / pxPerMeter / 10) * 10
  return {
    width: barWidth,
    mid: `${Math.round(meters / 2)}`,
    full: `${meters} m`
  }
}
