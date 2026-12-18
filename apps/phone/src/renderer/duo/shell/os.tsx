// Boot: builds the root element for one display and hands it to React. Nothing
// else lives here. The shell is springboard/, the device is device.ts, and the
// framework the apps link against is uikit/.

import { attachWindowDrag } from '../../lc/windowDrag.ts'
import { colors, fonts, layout, leading, tracking, typeScale } from '@duo/uikit/tokens.stylex.ts'
import * as stylex from '@stylexjs/stylex'
import { createRoot } from 'react-dom/client'
import { BOOT_FADE_MS, BOOT_MS, device } from './device.ts'
import { development } from './runtime/development.ts'
import { shots } from './runtime/photos.ts'
import { bootRegistry } from './runtime/registry.ts'
import { BootScreen } from './springboard/power.tsx'
import { SpringBoard } from './springboard/springboard.tsx'

/** Builds one display's OS. `w`/`hgt` in CSS px. `arg` is the deep link `boot` opens with. */
export function os(
  w: number,
  hgt: number,
  container: HTMLElement,
  boot?: string | null,
  arg?: string | null
): HTMLElement {
  const wide = w > 600
  // The root is handed to CSS3DObject before React has rendered anything, so
  // its own look is applied here by hand; everything inside is React.
  // Glass corners measured off Apple's mesh (10.7 mm inner; 11.4 mm outer,
  // 1.3 mm on its hinge edge). The active area sits 6 px in, concentric.
  const root = document.createElement('div')
  root.dataset.os = wide ? 'wide' : 'narrow'
  const p = stylex.props(styles.os, styles.size(w, hgt), wide ? styles.osWide : styles.osNarrow)
  root.className = p.className ?? ''
  for (const [k, v] of Object.entries(p.style ?? {})) root.style.setProperty(k, String(v))
  // CSS3DRenderer only attaches visible objects; hidden sandbox views still need a live document.
  root.style.display = 'none'
  container.append(root)
  attachWindowDrag(root, { onlyDirectTarget: true })
  installOsScroll(root)
  // Tap to wake. A block, not an expression: an `on*` handler returning false
  // cancels the event, and a cancelled pointerdown never focuses the field
  // under it, so nothing could be typed anywhere.
  root.onpointerdown = () => {
    if (device.asleep) device.wake()
  }
  // The registry boot is the long wait, so the display wears the same logo the
  // device shows coming out of a restart until the springboard can take over.
  const view = createRoot(root)
  view.render(<BootScreen />)
  void Promise.all([bootRegistry(), new Promise((r) => setTimeout(r, BOOT_MS))])
    .then(() => {
      const dev = [...development].find(([, value]) => value.bundle.release.manifest.id === boot)
      const board = <SpringBoard w={w} hgt={hgt} boot={dev?.[0] ?? boot} arg={arg} shots={shots} />
      // The logo fades over the springboard rather than cutting to it; same fragment
      // shape both times so React keeps the one SpringBoard instance.
      view.render(
        <>
          {board}
          <BootScreen leaving />
        </>
      )
      // biome-ignore lint/complexity/noUselessFragments: a bare `board` would change the root's type and remount it
      setTimeout(() => view.render(<>{board}</>), BOOT_FADE_MS)
    })
    .catch((error) => {
      view.render(<BootScreen error={`Apps unavailable: ${error.message}. Reload to retry.`} />)
    })
  return root
}

function canScrollOnAxis(el: HTMLElement, axis: 'x' | 'y'): boolean {
  const style = getComputedStyle(el)
  const ov = axis === 'y' ? style.overflowY : style.overflowX
  if (ov !== 'auto' && ov !== 'scroll') return false
  return axis === 'y' ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1
}

function canAdvance(el: HTMLElement, axis: 'x' | 'y', delta: number): boolean {
  if (delta === 0) return false
  if (axis === 'y') {
    return delta > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 0.5 : el.scrollTop > 0.5
  }
  return delta > 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - 0.5 : el.scrollLeft > 0.5
}

/**
 * Ensures mouse-wheel and drag-to-scroll work reliably across both unfolded and
 * CSS3D-transformed folded phone panels without leaking wheel zoom to OrbitControls.
 */
function installOsScroll(root: HTMLElement): void {
  root.addEventListener(
    'wheel',
    (e) => {
      e.stopPropagation()
      if (e.defaultPrevented) return
      e.preventDefault()

      const modeScale = e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? 320 : 1
      let dx = e.deltaX * modeScale
      let dy = e.deltaY * modeScale
      if (e.shiftKey && dx === 0 && dy !== 0) {
        dx = dy
        dy = 0
      }

      const rect = root.getBoundingClientRect()
      const scale = rect.width > 0 ? root.clientWidth / rect.width : 1
      let remX = dx * scale
      let remY = dy * scale

      let cur = (
        e.target instanceof Element ? e.target : ((e.target as Node | null)?.parentElement ?? null)
      ) as HTMLElement | null
      while (cur && cur !== root.parentElement) {
        if (remY !== 0 && canScrollOnAxis(cur, 'y') && canAdvance(cur, 'y', remY)) {
          const maxTop = Math.max(0, cur.scrollHeight - cur.clientHeight)
          const prevTop = cur.scrollTop
          const nextTop = Math.min(maxTop, Math.max(0, prevTop + remY))
          cur.scrollTop = nextTop
          remY -= nextTop - prevTop
        }
        if (remX !== 0 && canScrollOnAxis(cur, 'x') && canAdvance(cur, 'x', remX)) {
          const maxLeft = Math.max(0, cur.scrollWidth - cur.clientWidth)
          const prevLeft = cur.scrollLeft
          const nextLeft = Math.min(maxLeft, Math.max(0, prevLeft + remX))
          cur.scrollLeft = nextLeft
          remX -= nextLeft - prevLeft
        }
        if (Math.abs(remX) < 0.1 && Math.abs(remY) < 0.1) break
        if (cur === root) break
        cur = cur.parentElement
      }
    },
    { passive: false }
  )

  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    const targetEl = e.target instanceof Element ? e.target : ((e.target as Node | null)?.parentElement ?? null)
    if (!targetEl) return
    const appRoot = targetEl.closest('[data-app]:not([data-tile])') as HTMLElement | null
    if (!appRoot) return
    if (
      targetEl.closest(
        'input, textarea, select, option, [contenteditable="true"], [role="slider"], [data-lock], [data-homebar], [data-divider], [data-cc-pull], [data-testid="map-viewport"], canvas'
      )
    ) {
      return
    }

    let scroller: HTMLElement | null = null
    let scrollY = false
    let scrollX = false
    let cur: HTMLElement | null = targetEl as HTMLElement
    while (cur && cur !== appRoot.parentElement) {
      const yOk = canScrollOnAxis(cur, 'y')
      const xOk = canScrollOnAxis(cur, 'x')
      if (yOk || xOk) {
        scroller = cur
        scrollY = yOk
        scrollX = xOk
        break
      }
      cur = cur.parentElement
    }
    if (!scroller) return

    const targetScroller = scroller
    const startX = e.clientX
    const startY = e.clientY
    const startTop = targetScroller.scrollTop
    const startLeft = targetScroller.scrollLeft
    let dragging = false

    const onMove = (m: PointerEvent) => {
      const dx = m.clientX - startX
      const dy = m.clientY - startY
      if (!dragging) {
        if (Math.hypot(dx, dy) <= 8) return
        dragging = true
      }
      const r = targetScroller.getBoundingClientRect()
      if (scrollY) {
        const sy = r.height > 0 ? targetScroller.clientHeight / r.height : 1
        targetScroller.scrollTop = startTop - dy * sy
      }
      if (scrollX) {
        const sx = r.width > 0 ? targetScroller.clientWidth / r.width : 1
        targetScroller.scrollLeft = startLeft - dx * sx
      }
    }

    const onUp = () => {
      removeEventListener('pointermove', onMove)
      removeEventListener('pointerup', onUp)
      removeEventListener('pointercancel', onUp)
      if (!dragging) return
      const blockClick = (ev: MouseEvent) => {
        ev.preventDefault()
        ev.stopPropagation()
      }
      root.addEventListener('click', blockClick, { capture: true, once: true })
      setTimeout(() => root.removeEventListener('click', blockClick, { capture: true }), 50)
    }

    addEventListener('pointermove', onMove)
    addEventListener('pointerup', onUp)
    addEventListener('pointercancel', onUp)
  })
}

const styles = stylex.create({
  os: {
    position: 'relative',
    backgroundColor: colors.black,
    overflow: 'hidden',
    fontFamily: fonts.system,
    fontSize: typeScale.body,
    lineHeight: leading.body,
    letterSpacing: tracking.body,
    color: colors.white,
    pointerEvents: 'auto',
    backfaceVisibility: 'hidden',
    WebkitUserSelect: 'none',
    userSelect: 'none',
    cursor: 'default'
  },
  osWide: { borderRadius: layout.glassInner },
  osNarrow: {
    borderTopLeftRadius: layout.glassCoverHinge,
    borderTopRightRadius: layout.glassCoverFree,
    borderBottomRightRadius: layout.glassCoverFree,
    borderBottomLeftRadius: layout.glassCoverHinge
  },
  size: (w: number, h: number) => ({ width: w, height: h })
})
