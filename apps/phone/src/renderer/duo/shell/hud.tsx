// The single floating fold/unfold control outside the device and the frameless
// drag region. main.ts owns the hinge target angle; this file draws the
// outside fold toggle and reports clicks back through `HudEvents`.

import { chrome, colors, easing, glass, radius, shadow } from '@duo/uikit/tokens.stylex.ts'
import * as stylex from '@stylexjs/stylex'
import { useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'

export type HudEvents = {
  angle: (deg: number) => void
  toggle: () => void
  flip: () => void
  home: () => void
  reset: () => void
  spin: (on: boolean) => void
}

type State = { target: number }

const createStore = (initial: State) => {
  let state = initial
  const subs = new Set<() => void>()
  return {
    get: () => state,
    set: (patch: Partial<State>) => {
      state = { ...state, ...patch }
      for (const f of subs) f()
    },
    subscribe: (f: () => void) => {
      subs.add(f)
      return () => {
        subs.delete(f)
      }
    }
  }
}
type Store = ReturnType<typeof createStore>

export function mountHud(events: HudEvents) {
  const q = new URLSearchParams(location.search)
  const store = createStore({ target: 180 })
  if (q.get('hud') !== '0') {
    const container = document.body.appendChild(document.createElement('div'))
    createRoot(container).render(<Hud store={store} events={events} />)
  }
  return {
    angle: (_deg: number) => {},
    target: (deg: number) => store.set({ target: deg }),
    yaw: (_rad: number) => {},
    hideHint: () => {},
    spinning: () => false,
    orbit: (_azimuth: number, _polar: number, _distance: number, _yaw: number) => {}
  }
}

function Hud({ store, events }: { store: Store; events: HudEvents }) {
  const s = useSyncExternalStore(store.subscribe, store.get)
  const closed = s.target <= 90
  return (
    <div {...stylex.props(styles.ui)}>
      <button
        type="button"
        data-testid="fold-toggle-btn"
        {...stylex.props(styles.liquid, styles.foldBtn)}
        aria-label={closed ? 'Unfold phone' : 'Fold phone'}
        title={closed ? 'Open' : 'Close'}
        onClick={events.toggle}
      >
        <svg {...stylex.props(styles.svg)} viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2.5" y="4" width="7.5" height="12" rx="2" />
          <rect
            {...stylex.props(styles.lid, closed && styles.lidClosed)}
            x="10"
            y="4"
            width="7.5"
            height="12"
            rx="2"
          />
          <path d="M10 3 V17" opacity="0.5" />
        </svg>
      </button>
    </div>
  )
}

const ease = easing.inOut
const glassBlur = glass.blur
const reduce = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  ui: { position: 'fixed', inset: 0, zIndex: 1, pointerEvents: 'none' },
  liquid: {
    isolation: 'isolate',
    backgroundColor: chrome.hud,
    backdropFilter: glassBlur,
    WebkitBackdropFilter: glassBlur,
    boxShadow: `${shadow.rim},${shadow.float}`
  },
  foldBtn: {
    position: 'absolute',
    right: 8,
    top: '50%',
    transform: { default: 'translateY(-50%)', ':active': 'translateY(-50%) scale(0.9)' },
    width: 40,
    height: 40,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    borderRadius: radius.circle,
    pointerEvents: 'auto',
    WebkitAppRegion: 'no-drag',
    cursor: 'pointer',
    display: 'grid',
    placeItems: 'center',
    color: colors.white,
    backgroundColor: {
      default: 'rgba(28, 29, 34, 0.74)',
      ':hover': 'rgba(46, 48, 58, 0.88)',
      ':active': 'rgba(64, 67, 80, 0.96)'
    },
    transitionProperty: 'transform, background-color',
    transitionDuration: { default: '0.2s', ':active': '0.08s', [reduce]: '0s' },
    transitionTimingFunction: ease
  },
  svg: {
    display: 'block',
    width: 18,
    height: 18,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    overflow: 'visible'
  },
  lid: {
    transformBox: 'fill-box',
    transformOrigin: '0% 50%',
    transitionProperty: 'transform',
    transitionDuration: { default: '0.7s', [reduce]: '0s' },
    transitionTimingFunction: ease
  },
  lidClosed: { transform: 'scaleX(-1)' }
})
