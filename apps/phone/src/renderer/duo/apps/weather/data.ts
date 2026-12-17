import { os, transition } from '@duo/sdk'
import type { SYM } from '@duo/uikit/icons/index.ts'
import { useEffect, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { type Entry, type EntryEvent, entryView, inFlight, nextEntry, persisted } from './forecast-machine.ts'

export type Place = {
  id: string
  name: string
  region: string
  latitude: number
  longitude: number
  /** How a `local:` place was fixed: the GPS prompt, or the public IP's registry answer. */
  via?: 'gps' | 'ip'
}
export const home: Place = {
  id: 'sf',
  name: 'San Francisco',
  region: 'California, United States',
  latitude: 37.77,
  longitude: -122.42
}
type Preferences = { places: Place[]; selected: string; unit: 'C' | 'F' }
const key = 'weather:preferences'
const defaults: Preferences = { places: [home], selected: home.id, unit: 'C' }
function read(raw: string | null): Preferences {
  try {
    const p = JSON.parse(raw || 'null')
    if (
      p &&
      ['C', 'F'].includes(p.unit) &&
      Array.isArray(p.places) &&
      p.places.length &&
      p.places.every(
        (v: Place) =>
          typeof v.id === 'string' &&
          typeof v.name === 'string' &&
          typeof v.region === 'string' &&
          Number.isFinite(v.latitude) &&
          Number.isFinite(v.longitude)
      )
    )
      return { ...p, selected: p.places.some((v: Place) => v.id === p.selected) ? p.selected : p.places[0].id }
  } catch {
    /* A blocked storage area still allows a session. */
  }
  return defaults
}
let preferences = defaults
const listeners = new Set<() => void>()
const emit = () => {
  for (const listener of listeners) listener()
}
/** A city or unit change is a whole new screen; it cross-fades rather than snaps. */
const swap = () => transition(() => flushSync(emit))
export const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function update(patch: Partial<Preferences>) {
  preferences = { ...preferences, ...patch }
  void os.storage.set(key, JSON.stringify(preferences)).catch(() => {
    const place = preferences.places.find((p) => p.id === preferences.selected)!
    dispatch(place.id, { type: 'warn', message: 'Preferences were not saved. Try again.' })
    emit()
  })
  swap()
}
export const usePreferences = () => useSyncExternalStore(subscribe, () => preferences)
export function select(place: Place) {
  // My Location leads the list, like on iOS; there is at most one of them.
  const places = place.id.startsWith('local:')
    ? [place, ...preferences.places.filter((p) => !p.id.startsWith('local:'))]
    : preferences.places
  update({ selected: place.id, places: places.some((p) => p.id === place.id) ? places : [...places, place] })
}
export function remove(id: string) {
  const places = preferences.places.filter((p) => p.id !== id)
  if (places.length) update({ places, selected: preferences.selected === id ? places[0]!.id : preferences.selected })
}
export type Forecast = {
  current: Record<string, number>
  hourly: Record<string, number[]>
  daily: Record<string, number[]>
  timezone: string
  /** US AQI, when the air-quality service answered. */
  aqi?: number
}
const cache = new Map<string, Entry<Forecast>>()
/** Every change to an entry goes through the machine, so a stale result cannot land. */
function dispatch(id: string, event: EntryEvent<Forecast>) {
  const before = cache.get(id)
  const after = nextEntry(before, event)
  if (after === before) return false
  if (after) cache.set(id, after)
  return true
}
class OwnerGone extends Error {}
let requests = 0
/** The only handles that abort a running request; a superseded one is cut off here. */
const controllers = new Map<string, AbortController>()
export async function refresh(place: Place, force = false) {
  if (!os.owner) {
    if (force) await os.commands.send('refresh', place.id)
    return
  }
  const epoch = os.owner.epoch
  const prior = cache.get(place.id)
  if (inFlight(prior, epoch) || (!force && prior?.fetched && Date.now() - prior.fetched < 600_000)) return
  const request = ++requests
  const controller = new AbortController()
  controllers.get(place.id)?.abort()
  controllers.set(place.id, controller)
  dispatch(place.id, { type: 'start', request, epoch })
  emit()
  // Whether this request's outcome was the one the entry took; a superseded one leaves no trace.
  let applied = false
  try {
    const epochCheck = os.owner?.epoch
    if (epochCheck !== epoch) throw new OwnerGone()
    throw new Error('Offline forecast')
  } catch (error) {
    // A new owner re-asks for itself; the request that lost its owner is not a failure.
    applied =
      error instanceof OwnerGone || os.owner?.epoch !== epoch
        ? dispatch(place.id, { type: 'cancel', request })
        : dispatch(place.id, {
            type: 'fail',
            request,
            message: 'Unable to update weather. Check your connection and try again.'
          })
  } finally {
    if (controllers.get(place.id) === controller) controllers.delete(place.id)
    emit()
    if (applied && os.owner?.epoch === epoch) {
      try {
        await os.storage.set(`weather:forecast:${place.id}`, JSON.stringify(persisted(cache.get(place.id))))
        await publishWidget()
      } catch {
        dispatch(place.id, { type: 'warn', message: 'Weather could not be saved. Try again.' })
        emit()
      }
    }
  }
}
export function useForecast(place: Place) {
  const entry = useSyncExternalStore(subscribe, () => cache.get(place.id))
  useEffect(() => {
    void refresh(place)
  }, [place])
  return entryView(entry)
}
export async function search(_query: string, _signal: AbortSignal): Promise<Place[]> {
  return []
}
async function locateHere(_signal: AbortSignal): Promise<Place | null> {
  return null
}
/** Resolve the device's place from whichever view asks; only the owner actually asks. */
export async function locate(): Promise<Place | null> {
  if (!os.owner) {
    const request = crypto.randomUUID()
    // The owner's clock bounds its own work; this cap covers an owner that dies
    // mid-answer, since commands.send itself waits forever.
    const ask = (async () => {
      await os.commands.send('locate', request)
      const value = await os.session.get(`weather:locate:${request}`)
      await os.session.del(`weather:locate:${request}`)
      return value
    })()
    const value = await Promise.race([ask, new Promise<null>((resolve) => setTimeout(() => resolve(null), 30000))])
    try {
      const place = JSON.parse(value ?? 'null')
      return place && typeof place.id === 'string' ? (place as Place) : null
    } catch {
      return null
    }
  }
  return locateHere(ownerAbort.signal)
}
let locating = false
async function autoLocate() {
  if (!os.owner || locating) return
  locating = true
  try {
    const place = await locateHere(ownerAbort.signal)
    if (place) {
      select(place)
      void refresh(place, true)
    }
  } finally {
    locating = false
  }
}
export const temperature = (value: number | undefined, unit: 'C' | 'F') =>
  value == null ? '-' : `${Math.round(unit === 'F' ? (value * 9) / 5 + 32 : value)}°`
export const number = (value: number | undefined, suffix = '') =>
  value == null ? '-' : `${Math.round(value)}${suffix}`
export const clock = (
  time: number,
  timezone: string,
  options: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }
) => (Number.isFinite(time) ? new Date(time * 1000).toLocaleString('en-US', { ...options, timeZone: timezone }) : '-')
export type SymName = keyof typeof SYM
/** SF Symbol and label for a WMO weather code. */
export function condition(code: number, isDay = 1): [SymName, string] {
  if (code === 0) return [isDay ? 'sun' : 'moonStars', isDay ? 'Sunny' : 'Clear']
  if (code === 1 || code === 2) return [isDay ? 'cloudSun' : 'cloudMoon', 'Partly Cloudy']
  if (code === 3) return ['cloud', 'Cloudy']
  if (code === 45 || code === 48) return ['fog', 'Fog']
  if (code >= 51 && code <= 57) return ['drizzle', 'Drizzle']
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['snow', 'Snow']
  if (code >= 95) return ['storm', 'Thunderstorms']
  if (code >= 80 && code <= 82) return [isDay ? 'sunRain' : 'moonRain', 'Showers']
  if (code >= 65 || code === 82) return ['heavyRain', 'Heavy Rain']
  if (code >= 61 && code <= 82) return ['rain', 'Rain']
  return ['cloud', 'Unavailable']
}
export type Scene = 'clear' | 'night' | 'cloudy' | 'cloudyNight' | 'rain' | 'storm' | 'snow' | 'fog'
/** Which sky to paint. Precipitation wins over time of day, as in the real app. */
export function scene(code: number | undefined, isDay = 1): Scene {
  if (code == null) return isDay ? 'clear' : 'night'
  if (code >= 95) return 'storm'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 51) return 'rain'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 2) return isDay ? 'cloudy' : 'cloudyNight'
  return isDay ? 'clear' : 'night'
}
/** "10AM" the way the hourly strip writes it. */
export const hour = (time: number, timezone: string) => clock(time, timezone, { hour: 'numeric' }).replace(' ', '')

export function widgetSnapshot() {
  const place = preferences.places.find((p) => p.id === preferences.selected) || preferences.places[0]!
  const { data, error } = entryView(cache.get(place.id))
  return {
    name: place.name,
    temperature: temperature(data?.current.temperature_2m, preferences.unit),
    condition: data
      ? condition(data.current.weather_code!, data.current.is_day)[1]
      : error
        ? 'Unavailable'
        : 'Loading…',
    range: data
      ? `H:${temperature(data.daily.temperature_2m_max?.[0], preferences.unit)} L:${temperature(data.daily.temperature_2m_min?.[0], preferences.unit)}`
      : ''
  }
}

let ownerAbort = new AbortController()
async function publishWidget() {
  if (!os.owner) return
  const value = widgetSnapshot()
  const place = preferences.places.find((p) => p.id === preferences.selected) ?? home
  await os.widget.set('small', {
    arg: place.id,
    tint: 'glass',
    lines: [
      { role: 'label', text: value.name.slice(0, 64) },
      { role: 'value', text: value.temperature },
      { role: 'caption', text: entryView(cache.get(place.id)).error ? 'Offline · cached forecast' : value.condition },
      { role: 'caption', text: value.range }
    ]
  })
}
export async function initializeWeather() {
  let revision = 0
  let unwatch: (() => void) | undefined
  const apply = (k: string, v: string | null) => {
    if (k === key) preferences = read(v)
    if (k.startsWith('weather:forecast:')) {
      try {
        // Older writes also carried a `loading` flag; only data, time and error are read back.
        if (v) {
          const stored = JSON.parse(v)
          dispatch(k.slice(17), { type: 'restore', data: stored.data, fetched: stored.fetched, error: stored.error })
        } else cache.delete(k.slice(17))
      } catch {
        /* Ignore invalid old cache entries. */
      }
    }
  }
  const load = async () => {
    unwatch?.()
    let cursor: string | undefined
    do {
      const snap = await os.storage.snapshot(cursor)
      revision = snap.rev
      cursor = snap.cursor
      for (const [k, v] of snap.entries) apply(k, v)
    } while (cursor)
    unwatch = os.storage.watch(revision, (change) => {
      if (change.rev < 0 || change.rev > revision + 1) {
        void load()
        return
      }
      if (change.rev <= revision) return
      revision = change.rev
      // Our own write echoes back here; only a change we have not shown yet is worth a cross-fade.
      const before = JSON.stringify(preferences)
      apply(change.k, change.v)
      if (change.k === key && JSON.stringify(preferences) !== before) swap()
      else emit()
    })
    emit()
  }
  await load()
  const reconcile = () => {
    if (os.owner) {
      const place = preferences.places.find((p) => p.id === preferences.selected) ?? home
      void refresh(place)
    }
  }
  os.onOwner(() => {
    ownerAbort.abort()
    ownerAbort = new AbortController()
    reconcile()
    void autoLocate()
  })
  os.onView((view) => {
    if (view.visible) reconcile()
  })
  os.commands.onCommand(async ({ type, payload }) => {
    if (type === 'refresh') {
      const place = preferences.places.find((p) => p.id === payload)
      if (place) await refresh(place, true)
    }
    if (type === 'search') {
      const { query, request } = JSON.parse(payload)
      await os.session.set(`weather:search:${request}`, JSON.stringify(await search(query, ownerAbort.signal)))
    }
    if (type === 'locate') {
      await os.session.set(`weather:locate:${payload}`, JSON.stringify(await locateHere(ownerAbort.signal)))
    }
  })
  os.session.onArg((arg) => {
    if (preferences.places.some((p) => p.id === arg)) update({ selected: arg })
  })
  if (os.session.arg && preferences.places.some((p) => p.id === os.session.arg)) update({ selected: os.session.arg })
  setInterval(reconcile, 30000)
  reconcile()
  void autoLocate()
}
