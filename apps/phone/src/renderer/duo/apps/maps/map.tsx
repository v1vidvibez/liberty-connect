import type { PhoneSnapshotView } from '../../../types.ts'
import type { CameraMode } from '@liberty-connect/map-core'
import { Menu } from '@duo/uikit'
import { Sym } from '@duo/uikit/sym.tsx'
import { colors, glass, radius, shadow, typeScale, weight } from '@duo/uikit/tokens.stylex.ts'
import * as stylex from '@stylexjs/stylex'
import { type PointerEvent, useEffect, useRef, useState } from 'react'
import {
  GLYPH,
  MAP_SIZE,
  MAX_Z,
  type MapKind,
  MIN_LABEL_Z,
  MIN_Z,
  PLACES,
  type Place,
  project,
  scale,
  unproject,
  type View,
  zoomAt
} from './data.ts'
import { Glyph } from './glyphs.tsx'
import type { Route } from './live.ts'
import { styles } from './styles.ts'

type Props = {
  view: View
  mode: CameraMode
  onView: (v: View) => void
  onManualView: (v: View) => void
  flyTo: (v: View) => void
  kind: MapKind
  onKind: (k: MapKind) => void
  sel: Place | null
  onSelect: (p: Place) => void
  results: Place[] | null
  me: { lat: number; lon: number }
  pulse: boolean
  routes: Route[] | null
  active: number
  onRoute: (i: number) => void
  pinless: boolean
  onInterrupt: () => void
  onCoast: (vx: number, vy: number) => void
  onLocate: () => void
  onDropPin: (lat: number, lon: number) => void
  calibrationVerified: boolean
  livePlayers: PhoneSnapshotView['livePlayers']
  padX: number
  padYFrac: number
}

const clamp = (z: number) => Math.min(MAX_Z, Math.max(MIN_Z, z))

export function MapCanvas({
  view,
  mode,
  onView: _onView,
  onManualView,
  flyTo,
  kind,
  onKind,
  sel,
  onSelect,
  results,
  me,
  pulse,
  routes,
  active,
  onRoute,
  onInterrupt,
  onCoast,
  onLocate,
  onDropPin,
  calibrationVerified,
  livePlayers,
  padX,
  padYFrac,
  pinless
}: Props) {
  const surface = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [drag, setDrag] = useState(false)
  const [menu, setMenu] = useState(false)
  const from = useRef<{ px: number; py: number; x: number; y: number } | null>(null)
  // Last few pointer deltas, for the flick's take-off speed.
  const trail = useRef<{ t: number; x: number; y: number }[]>([])
  const hold = useRef<number | null>(null)
  // The long-press fires 600ms later, after any flight may have moved the view;
  // it unprojects against whatever the camera is then, not what it was at down.
  const viewRef = useRef(view)
  viewRef.current = view

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setBox({ w: e!.contentRect.width, h: e!.contentRect.height }))
    ro.observe(surface.current!)
    return () => ro.disconnect()
  }, [])

  // A held press can outlive the component; don't let it drop a pin after close.
  useEffect(
    () => () => {
      if (hold.current !== null) clearTimeout(hold.current)
    },
    []
  )

  // React's wheel listener is passive; zoom must preventDefault, so it binds natively.
  useEffect(() => {
    const el = surface.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      onInterrupt()
      const r = el.getBoundingClientRect()
      const k = box.w / r.width
      onManualView(
        zoomAt(
          view,
          -e.deltaY * 0.004,
          (e.clientX - r.left) * k,
          (e.clientY - r.top) * k,
          box.w,
          box.h,
          padX,
          padYFrac * box.h
        )
      )
    }
    const dbl = (e: MouseEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const k = box.w / r.width
      flyTo(zoomAt(view, 1, (e.clientX - r.left) * k, (e.clientY - r.top) * k, box.w, box.h, padX, padYFrac * box.h))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('dblclick', dbl)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('dblclick', dbl)
    }
  })

  const padY = Math.round(box.h * padYFrac)
  const centre = project(view.lat, view.lon, view.z)
  const left = centre.x - (box.w + padX) / 2
  const top = centre.y - (box.h - padY) / 2
  const mapScale = 2 ** (view.z - 14)
  const dark = kind === 'satellite'

  const place = (lat: number, lon: number) => {
    const p = project(lat, lon, view.z)
    return { x: p.x - left, y: p.y - top }
  }
  const mapOrigin = place(0, 0)
  const mapSpan = MAP_SIZE * mapScale
  // Point-to-polyline distance, so a tap on a grey route picks it.
  const near = (px: number, py: number, r: Route) => {
    const pts = r.pts.map(([la, lo]) => place(la, lo))
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k]!
      const b = pts[k + 1]!
      const dx = b.x - a.x
      const dy = b.y - a.y
      const l2 = dx * dx + dy * dy
      const t = l2 ? Math.min(1, Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / l2)) : 0
      if (Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy)) < 10) return true
    }
    return false
  }
  const zoom = (by: number) => onManualView({ ...view, z: clamp(view.z + by) })
  const panEast = () => onManualView({ ...view, lon: view.lon + 120 })
  const stop = (e: PointerEvent) => e.stopPropagation()
  const dot = place(me.lat, me.lon)
  // Centred on the dot, the arrow fills like iOS's; the first pan hollows it again.
  const at = project(me.lat, me.lon, view.z)
  const mid = project(view.lat, view.lon, view.z)
  const centred = Math.hypot(at.x - mid.x, at.y - mid.y) < 1
  const ruler = scale(view.lat, view.z)

  // A route covers the canvas; while it is up the loose pins bow out.
  const marks = pinless ? [] : (results ?? PLACES)
  const pin = (p: Place) => {
    const at = place(p.lat, p.lon)
    if (at.x < -60 || at.y < -60 || at.x > box.w + 60 || at.y > box.h + 60) return null
    const on = sel?.id === p.id
    return (
      <button
        // Selection remounts the pin, so the marker pops in rather than swelling in place.
        key={on ? `${p.id}!` : p.id}
        type="button"
        aria-label={p.name}
        aria-pressed={on}
        onPointerDown={stop}
        onClick={() => onSelect(p)}
        {...stylex.props(styles.pin, styles[p.category], on && styles.marker, styles.at(at.x, at.y))}
      >
        <Sym name={GLYPH[p.category]} size={on ? 20 : 12} />
        {(on || view.z >= MIN_LABEL_Z) && (
          <span {...stylex.props(styles.pinLabel, on && styles.markerLabel, dark && styles.onDark)}>{p.name}</span>
        )}
      </button>
    )
  }

  return (
    <div
      ref={surface}
      data-testid="map-viewport"
      data-camera-mode={mode}
      data-camera-zoom={mapScale.toFixed(2)}
      data-camera-center={`${Math.round(view.lon)},${Math.round(view.lat)}`}
      {...stylex.props(styles.surface, drag && styles.dragging, dark && localStyles.darkSurface)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        onInterrupt()
        from.current = { px: e.clientX, py: e.clientY, x: centre.x, y: centre.y }
        trail.current = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }]
        setDrag(true)
        setMenu(false)
        // Held still long enough, a press drops a pin rather than grabs the map.
        // Client px are the CSS3D display's scaled px; the world maths wants the
        // surface's own layout px, so every coordinate crosses `k` first.
        hold.current = window.setTimeout(() => {
          const v = viewRef.current
          const c = project(v.lat, v.lon, v.z)
          const r = surface.current!.getBoundingClientRect()
          const k = box.w / r.width
          const p = unproject(
            c.x - (box.w + padX) / 2 + (e.clientX - r.left) * k,
            c.y - (box.h - padY) / 2 + (e.clientY - r.top) * k,
            v.z
          )
          onDropPin(p.lat, p.lon)
        }, 600)
      }}
      onPointerMove={(e) => {
        const f = from.current
        if (!f) return
        if (hold.current !== null && Math.hypot(e.clientX - f.px, e.clientY - f.py) > 8) {
          clearTimeout(hold.current)
          hold.current = null
        }
        trail.current = [...trail.current.slice(-6), { t: e.timeStamp, x: e.clientX, y: e.clientY }]
        const k = box.w / surface.current!.getBoundingClientRect().width
        onManualView({ ...view, ...unproject(f.x - (e.clientX - f.px) * k, f.y - (e.clientY - f.py) * k, view.z) })
      }}
      onPointerUp={(e) => {
        from.current = null
        setDrag(false)
        if (hold.current !== null) {
          clearTimeout(hold.current)
          hold.current = null
        }
        const tr = trail.current
        // A tap near a grey line picks that way there instead, like Apple Maps.
        if (routes && tr.length && Math.hypot(e.clientX - tr[0]!.x, e.clientY - tr[0]!.y) < 5) {
          const r = surface.current!.getBoundingClientRect()
          const k = box.w / r.width
          const px = (e.clientX - r.left) * k
          const py = (e.clientY - r.top) * k
          for (let i = 0; i < routes.length; i++) {
            if (i !== active && near(px, py, routes[i]!)) {
              onRoute(i)
              trail.current = []
              return
            }
          }
        }
        if (tr.length > 2) {
          const dt = tr[tr.length - 1]!.t - tr[0]!.t
          const k = box.w / surface.current!.getBoundingClientRect().width
          if (dt > 0 && dt < 150)
            onCoast(
              ((tr[tr.length - 1]!.x - tr[0]!.x) / dt) * 1000 * k,
              ((tr[tr.length - 1]!.y - tr[0]!.y) / dt) * 1000 * k
            )
        }
        trail.current = []
      }}
      onPointerCancel={() => {
        from.current = null
        setDrag(false)
        trail.current = []
        if (hold.current !== null) {
          clearTimeout(hold.current)
          hold.current = null
        }
      }}
    >
      <img
        src="/map/placeholder-map.svg"
        alt="Liberty County"
        draggable={false}
        {...stylex.props(
          styles.tile,
          localStyles.mapImage(mapOrigin.x, mapOrigin.y, mapSpan),
          dark && localStyles.darkMapImg
        )}
      />

      {routes && (
        <svg {...stylex.props(styles.route)} width={box.w} height={box.h} viewBox={`0 0 ${box.w} ${box.h}`}>
          <title>Route options</title>
          {routes.map((r, i) => {
            if (i === active) return null
            const pts = r.pts.map(([la, lo]) => place(la, lo))
            return (
              <polyline
                key={`${r.distance}-${r.duration}`}
                points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                fill="none"
                {...stylex.props(styles.routeOff)}
              />
            )
          })}
          {routes[active] && (
            <>
              <polyline
                points={routes[active]!.pts.map(([la, lo]) => {
                  const p = place(la, lo)
                  return `${p.x.toFixed(1)},${p.y.toFixed(1)}`
                }).join(' ')}
                fill="none"
                {...stylex.props(styles.routeCase)}
              />
              <polyline
                points={routes[active]!.pts.map(([la, lo]) => {
                  const p = place(la, lo)
                  return `${p.x.toFixed(1)},${p.y.toFixed(1)}`
                }).join(' ')}
                fill="none"
                {...stylex.props(styles.routeOn)}
              />
            </>
          )}
        </svg>
      )}

      {marks.map((p) => pin(p))}
      {pinless && sel && pin(sel)}
      {calibrationVerified &&
        livePlayers.map((lp) => {
          const p = place(1024, 1024)
          return (
            <div
              key={lp.username}
              data-testid={`live-player-marker-${lp.username}`}
              {...stylex.props(localStyles.liveMarker, styles.at(p.x, p.y))}
              title={lp.username}
            >
              {lp.username.slice(0, 3)}
            </div>
          )
        })}

      {pulse && <span {...stylex.props(styles.mePulse, styles.at(dot.x, dot.y))} />}
      <span {...stylex.props(styles.me, styles.at(dot.x, dot.y))} />

      <div {...stylex.props(styles.chrome, styles.pad(padX, padY))}>
        {!calibrationVerified && (
          <div data-testid="map-unverified-banner" {...stylex.props(localStyles.unverifiedBanner)}>
            Unverified calibration — live markers and live routing hidden until ≥ 3 anchors verify.
          </div>
        )}
        <div {...stylex.props(styles.scale, dark && styles.onDark)}>
          <div {...stylex.props(styles.ticks, styles.bar(ruler.width))}>
            <span>0</span>
            <span>{ruler.mid}</span>
            <span>{ruler.full}</span>
          </div>
          <div {...stylex.props(styles.rule, styles.bar(ruler.width), dark && styles.ruleDark)} />
        </div>

        <div {...stylex.props(styles.controls)} onPointerDown={stop}>
          <button
            type="button"
            aria-label="Map type"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
            {...stylex.props(styles.control, styles.alone, menu && styles.on)}
          >
            <Sym name={dark ? 'globe' : 'map'} size={15} />
          </button>
          <button
            type="button"
            data-testid="map-recenter"
            aria-label="Centre on my location"
            aria-pressed={centred}
            onClick={onLocate}
            {...stylex.props(styles.control, styles.alone, styles.on)}
          >
            {centred ? <Sym name="location" size={14} /> : <Glyph name="locate" size={16} />}
          </button>
          <div {...stylex.props(styles.stack)}>
            <button
              type="button"
              data-testid="map-zoom-in"
              aria-label="Zoom in"
              disabled={view.z >= MAX_Z}
              onClick={() => zoom(0.8)}
              {...stylex.props(styles.control)}
            >
              <Sym name="plus" size={13} />
            </button>
            <span {...stylex.props(styles.divider)} />
            <button
              type="button"
              data-testid="map-zoom-out"
              aria-label="Zoom out"
              disabled={view.z <= MIN_Z}
              onClick={() => zoom(-0.8)}
              {...stylex.props(styles.control)}
            >
              <Sym name="minus" size={13} />
            </button>
            <span {...stylex.props(styles.divider)} />
            <button
              type="button"
              data-testid="map-pan-east"
              aria-label="Pan east"
              onClick={panEast}
              {...stylex.props(styles.control)}
            >
              <Sym name="forward" size={13} />
            </button>
          </div>
        </div>

        <Menu
          open={menu}
          onClose={() => setMenu(false)}
          onPointerDown={stop}
          size={12}
          xstyle={styles.menu}
          itemStyle={styles.menuItem}
          items={(['explore', 'satellite'] as const).map((k) => ({
            label: (
              <>
                <Sym name={k === 'explore' ? 'map' : 'globe'} size={14} />
                {k === 'explore' ? 'Explore' : 'Satellite'}
              </>
            ),
            checked: kind === k,
            onSelect: () => onKind(k)
          }))}
        />

        <div {...stylex.props(styles.legal)}>Liberty County · Local Guide</div>
      </div>
    </div>
  )
}

const localStyles = stylex.create({
  mapImage: (x: number, y: number, size: number) => ({
    left: x,
    top: y,
    width: size,
    height: size,
    maxWidth: 'none',
    maxHeight: 'none'
  }),
  darkSurface: {
    backgroundColor: '#0e141f'
  },
  darkMapImg: {
    filter: 'invert(0.88) hue-rotate(180deg) brightness(0.82)'
  },
  unverifiedBanner: {
    position: 'absolute',
    top: 10,
    left: 12,
    right: 54,
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 244, 214, 0.92)',
    color: '#5a3d00',
    fontSize: typeScale.caption1,
    fontWeight: weight.semibold,
    boxShadow: shadow.card,
    backdropFilter: glass.blur,
    WebkitBackdropFilter: glass.blur,
    pointerEvents: 'auto'
  },
  liveMarker: {
    position: 'absolute',
    transform: 'translate(-50%, -50%)',
    paddingTop: 2,
    paddingBottom: 2,
    paddingLeft: 6,
    paddingRight: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.blue,
    color: colors.white,
    fontSize: typeScale.caption2,
    fontWeight: weight.semibold,
    boxShadow: shadow.card
  }
})
