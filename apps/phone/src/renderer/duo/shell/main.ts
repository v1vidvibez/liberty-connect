import { getActivePhoneApi } from '../../lc/bridgeStore.ts'
import { attachWindowDrag } from '../../lc/windowDrag.ts'
import { loadIcons, loadImage, WALL_KEY } from '@duo/uikit/icons/index.ts'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { USDLoader } from 'three/addons/loaders/USDLoader.js'
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js'
import { buttons } from './buttons.ts'
import { cancel, cue } from './cues.ts'
import { booted, busy, device, follow, goHome, lockState, setPose, unlockAll } from './device.ts'
import { press } from './device-buttons.ts'
import { hear } from './embed-device.ts'
import { embedStart, nextEmbed, type Pose } from './embed-machine.ts'
import { flatPanels } from './flat-panels.ts'
import { foldClip, panelGone } from './fold-clip.ts'
import { free, type Homing, nextHoming } from './homing-machine.ts'
import { mountHud } from './hud.tsx'
import { isDesktop } from './native.ts'
import { os } from './os.tsx'
import { startBuilderPreview } from './runtime/builder-preview.ts'
import { updateDisplays } from './runtime/display.ts'
import { subscribeWidgets, widgetSnapshot } from './runtime/widgets.tsx'
import { screen } from './screen.ts'
import foldGlsl from './shaders/fold.ts'
import screenGlsl from './shaders/screen.ts'
import { subscribeGrid } from './springboard/grid.ts'
import { toggles } from './springboard/toggles.ts'
import { subscribeWallpaper, wallpaper } from './springboard/wallpaper.ts'
import { saveView, view } from './view.ts'

// Units are centimetres: Apple's USDZ is in metres and gets scaled by 100, then
// dropped by 5.8974 so the hinge sits at the origin. The body is Apple's own
// model (public/model, see scripts/prepare-model.py).
const HINGE_Z = 0.275454 // hinge axis, cm in front of the origin
const INNER_Z = 0.24948 // inner display glass plane
const OUTER_Z = 2 * HINGE_Z - 0.825538 // outer display glass plane when open
const EYE = new THREE.Vector3(0, 0, 40)
// Display rectangles in cm: x, y, width, height.
const INNER = new THREE.Vector4(-7.89935, 0.34562 - 5.8974, 15.7987, 11.1035)
const OUTER = new THREE.Vector4(0.23396, 0.27173 - 5.8974, 7.73936, 11.2513).multiplyScalar(
  (EYE.z - INNER_Z) / (EYE.z - 0.825538)
)

const mix = (a: number, b: number, t: number) => a + (b - a) * t
// GLSL has no imports: hand the shaders their constants as defines.
const defines = `#define HINGE_Z ${HINGE_Z}\n#define INNER_Z ${INNER_Z}\n#define OUTER_Z ${OUTER_Z.toFixed(6)}\n`
const foldShader = defines + foldGlsl
const screenShader = defines + screenGlsl

// The desktop window is transparent and frameless: the wallpaper is the backdrop.
document.documentElement.classList.toggle('web', !isDesktop)
startBuilderPreview()

// An embedding page drives the backdrop, the pose and what the phone is doing: `?bg=` at
// load, then `{ deg, yaw, bg, paused, app, arg, cue }` by postMessage (cues in cues.ts),
// and `{ hear }` to be told the hardware events an app would hear (embed-device.ts),
// `{ spots }` to be told where the buttons are on screen, every frame they move.
// Same-origin only, so the site that ships the shell is the only sender. Registered before the model loads so a
// message sent at the frame's load event is not lost; the pose waits below.
// The bridge's state is one value (embed-machine.ts); a pose sent before the model loads waits in it.
let embed = embedStart
const paint = (bg: string | null) => {
  if (bg) document.body.style.background = bg
}
// In a frame the page behind it is the backdrop: the light default belongs to
// the standalone page, and painting it here is a white card on a dark site for
// as long as the embedder's `bg` takes to arrive.
const embedded = parent !== window
if (embedded) document.body.style.background = 'transparent'
paint(new URLSearchParams(location.search).get('bg'))
// Development runs the site and the shell on two localhost ports; that pair is the one exception.
const local = (o: string) => location.hostname === 'localhost' && new URL(o).hostname === 'localhost'
/** False until the first frame the phone is drawn in; the scene fades in there. */
let shown = false
addEventListener('message', (e: MessageEvent<Pose>) => {
  if (e.source !== parent || typeof e.data !== 'object' || !e.data) return
  if (e.origin !== location.origin && !local(e.origin)) {
    console.warn(
      `[duo] embed message from ${e.origin} ignored: only ${location.origin} or a localhost page may drive the shell`
    )
    return
  }
  // `hello` is the page saying it is listening now. Both announcements below can
  // land before an embedding page has hydrated, which would leave the frame
  // hidden for good, so the state is repeated on request.
  if (e.data.hello) announce(shown ? { ready: true } : { live: true })
  if (typeof e.data.bg === 'string') paint(e.data.bg)
  if (Array.isArray(e.data.hear)) hear(e.data.hear, e.origin)
  embed = nextEmbed(embed, { type: 'message', data: e.data, origin: e.origin })
  if (embed.phase === 'ready') pose(e.data)
})
// The embedder cannot rely on the frame's load event: a frame that starts from
// server-rendered HTML can be loaded before the page's React has attached a
// listener, and cross-origin it cannot read the frame's readyState either. So
// the frame speaks first, here (ready for a message) and again on its first
// drawn frame (ready to be looked at). The messages carry nothing, so the
// referrer is address enough.
const announce = (m: { live?: true; ready?: true }) => {
  if (!embedded) return
  try {
    parent.postMessage(m, new URL(document.referrer).origin)
  } catch {
    parent.postMessage(m, '*')
  }
}
announce({ live: true })

const MODEL_ORIGIN = '/model/iPhone_Duo_Render.usdc'
const modelLoad = new USDLoader().loadAsync(MODEL_ORIGIN)

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setClearColor(0xf6f6f3, 0)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.18
document.body.appendChild(renderer.domElement)

const scene = new THREE.Scene()
const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
pmrem.dispose()
scene.environmentIntensity = 1.35
scene.add(new THREE.HemisphereLight(0xffffff, 0xb5baa8, 1.8))
const key = new THREE.DirectionalLight(0xfffcf5, 2.6)
key.position.set(-15, 25, 30)
scene.add(key)
const rim = new THREE.DirectionalLight(0xe8edf5, 2)
rim.position.set(15, 5, -15)
scene.add(rim)

const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 250)
camera.position.copy(EYE)

const controls = new OrbitControls(camera, renderer.domElement)
// OrbitControls.connect() sets `touch-action: none` on the canvas, which claims
// every touch for orbiting. The canvas covers the whole frame, so on a phone the
// page behind it could not be scrolled at all. Hand vertical drags back: turning
// the phone is a horizontal gesture anyway, and taps still reach the icons.
renderer.domElement.style.touchAction = 'pan-y'
controls.enabled = false
controls.enableDamping = true
controls.enableRotate = false
controls.enablePan = false
controls.enableZoom = false
controls.minDistance = 21
controls.maxDistance = 65
controls.target.set(0, 0, HINGE_Z)
controls.update()

// Dragging on the phone edges/bezel moves the Electron window instead of rotating the 3D phone.
attachWindowDrag(renderer.domElement)

// `phone` turns with the Flip button; `body` inside it gives a little under a
// finger on a button (packages/shell/buttons.ts) and carries every mesh and panel.
const phone = new THREE.Group()
scene.add(phone)
const body = new THREE.Group()
phone.add(body)
// 0 open, PI closed. Shared by every moving mesh's vertex shader.
const bend = { value: 0 }

// Screen textures, baked by packages/shell/screen.ts (metres in, canvas out).
const icons = await loadIcons(wallpaper())
function screenMaterial(tex: THREE.Texture, frame: THREE.Vector4, gradient: [number, number]) {
  const img = tex.image as HTMLCanvasElement
  return {
    material: new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
    frame: { value: frame },
    gradient: { value: new THREE.Vector2(...gradient) },
    pixel: { value: new THREE.Vector2(1 / img.width, 1 / img.height) }
  }
}
const maxAniso = renderer.capabilities.getMaxAnisotropy()
const bake = (lock: boolean) => {
  const t = {
    inner: screen(INNER.z / 100, INNER.w / 100, true, icons, lock),
    outer: screen(OUTER.z / 100, OUTER.w / 100, false, icons, lock)
  }
  t.inner.anisotropy = t.outer.anisotropy = maxAniso
  return t
}
let home = bake(false)
let lockshot = bake(true)
/** Draws the home screen again; the textures it replaces go, GPU copies and all. */
const rebake = () => {
  const previous = home
  home = bake(false)
  previous.inner.dispose()
  previous.outer.dispose()
}
let weatherSnapshot = JSON.stringify(widgetSnapshot())
subscribeWidgets(() => {
  const next = JSON.stringify(widgetSnapshot())
  if (next === weatherSnapshot) return
  weatherSnapshot = next
  rebake()
})
// The grid follows the registry as well as the finger, so one subscription covers both.
subscribeGrid(rebake)
// A new wallpaper is under everything, the lock screen included.
subscribeWallpaper(async () => {
  icons[WALL_KEY] = await loadImage(wallpaper())
  rebake()
  lockshot.inner.dispose()
  lockshot.outer.dispose()
  lockshot = bake(true)
})
const screens = {
  inner: screenMaterial(home.inner, INNER, [0.5, 0]),
  outer: screenMaterial(home.outer, OUTER, [0, 1])
}
// The baked lock screen carries the real time like the live one: redraw it on
// the minute so the numerals do not jump when a fold swaps live for baked.
const onMinute = () => {
  if (lockState.locked) {
    lockshot.inner.dispose()
    lockshot.outer.dispose()
    lockshot = bake(true)
  }
  setTimeout(onMinute, 60_000 - (Date.now() % 60_000))
}
setTimeout(onMinute, 60_000 - (Date.now() % 60_000))

const MOVING = 'upTUAKvMVkPOMKq'
const FIXED = 'SiftyleUEEZwLhF'
const FLEXIBLE = ['JnJdTkxbQgUtLwU', 'xdyyaajWsatVNxN', 'UXtsBZYlaUvHoEh', 'MvKPXGSdYDVvSpk']
const SCREEN: Record<string, keyof typeof screens> = { UXtsBZYlaUvHoEh: 'inner', hhgAIoCGsHXeDPY: 'outer' }
/**
 * Apple's file carries a 96-vertex proxy the size of the whole phone and 6.1 cm
 * deep, five times the body's thickness, that paints nothing at any pose
 * (docs/debug.md §2). It is in no other list because it costs nothing to draw;
 * `frame()` is the one place its bounds would matter, and there they would
 * shrink the phone by a third.
 */
const PHANTOM = 'lJPfQMFXvvcmdtA'

/**
 * The phone's bounds for `frame()`, in body space and in two piles: what the
 * fold shader turns and what it leaves. It turns the first pile itself, because
 * the fold lives in a vertex shader and a mesh's own bounds never see it.
 * A box per mesh rather than one union: the camera plateau is 0.85 cm deep in
 * its own corner, and a union would carry that depth out to the far corners and
 * shrink the phone for a corner that is not there.
 */
const still: THREE.Box3[] = []
const folds: THREE.Box3[] = []
const flex: THREE.Box3[] = []

const model = await modelLoad
model.scale.multiplyScalar(100)
model.updateMatrixWorld(true)
model.traverse((object) => {
  const src = object as THREE.Mesh
  if (!src.isMesh) return
  const geometry = src.geometry.clone().applyMatrix4(src.matrixWorld)
  geometry.translate(0, -5.8974, 0)
  let ancestor: THREE.Object3D | null = object
  while (ancestor && ancestor.name !== MOVING && ancestor.name !== FIXED) ancestor = ancestor.parent
  const moving = ancestor?.name === MOVING
  const flexible = FLEXIBLE.includes(object.name)
  const kind = SCREEN[object.name]
  const material: THREE.Material = kind ? screens[kind].material : (src.material as THREE.Material).clone()
  if (kind) {
    const p = geometry.attributes.position!
    const uv = new Float32Array(p.count * 2)
    for (let i = 0; i < p.count; i++) {
      uv[i * 2] = kind === 'inner' ? (p.getX(i) - INNER.x) / INNER.z : (-OUTER.x - p.getX(i)) / OUTER.z
      uv[i * 2 + 1] = kind === 'inner' ? (p.getY(i) - INNER.y) / INNER.w : (p.getY(i) - OUTER.y) / OUTER.w
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  }
  if (moving || flexible) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.foldAngle = bend
      if (kind) {
        shader.uniforms.uiFrame = screens[kind].frame
        shader.uniforms.uiGradient = screens[kind].gradient
        shader.uniforms.uiReferenceEye = { value: EYE }
        shader.uniforms.uiPixel = screens[kind].pixel
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <map_pars_fragment>',
            `#include <map_pars_fragment>\n${kind === 'inner' ? '#define INNER_UI' : ''}\n${screenShader}`
          )
          .replace('#include <map_fragment>', 'diffuseColor.rgb *= screenColor();')
        shader.vertexShader = `varying vec3 vUIPosition;\n${shader.vertexShader}`.replace(
          '#include <project_vertex>',
          'vUIPosition = transformed;\n#include <project_vertex>'
        )
      }
      shader.vertexShader = `${flexible ? '#define FLEXIBLE_SCREEN\n' : ''}${foldShader}\n${shader.vertexShader}`
        .replace(
          '#include <begin_vertex>',
          flexible
            ? 'vec4 folded = bendStrip(position);\nvec3 transformed = vec3(folded.x, position.y, folded.y);'
            : 'vec2 folded = rotateHinge(position.xz);\nvec3 transformed = vec3(folded.x, position.y, folded.y);'
        )
        .replace(
          '#include <beginnormal_vertex>',
          `
          vec3 objectNormal = vec3(normal);
          ${flexible ? 'vec4 strip = bendStrip(position); float a = atan(-strip.w, strip.z);' : 'float a = foldAngle;'}
          objectNormal.x = cos(a) * normal.x + sin(a) * normal.z;
          objectNormal.z = -sin(a) * normal.x + cos(a) * normal.z;`
        )
    }
    material.customProgramCacheKey = () => `${flexible ? 'fold-flexible' : 'fold-cover'}-${kind ?? 'body'}`
  }
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = object.name
  mesh.frustumCulled = false
  body.add(mesh)
  if (object.name !== PHANTOM) {
    geometry.computeBoundingBox()
    if (flexible) flex.push(geometry.boundingBox as THREE.Box3)
    else (moving ? folds : still).push(geometry.boundingBox as THREE.Box3)
  }
})
// A flexible strip spans both halves and only bends where it crosses the hinge,
// so its box is cut there: the moving side turns, the rest stays. Whole, it
// would swing the fixed half's width through the air when closed and drag the
// fit's bounds a quarter of a phone off the real one.
{
  const movingSide = Math.sign(folds.reduce((x, b) => x + b.min.x + b.max.x, 0))
  for (const box of flex) {
    const turned = box.clone()
    const kept = box.clone()
    if (movingSide < 0) {
      turned.max.x = Math.min(turned.max.x, 0)
      kept.min.x = Math.max(kept.min.x, 0)
    } else {
      turned.min.x = Math.max(turned.min.x, 0)
      kept.max.x = Math.min(kept.max.x, 0)
    }
    if (!turned.isEmpty()) folds.push(turned)
    if (!kept.isEmpty()) still.push(kept)
  }
}
const hardware = buttons(body, camera, renderer.domElement, press)

// The flash LED beside the rear cameras: Apple's 3.4 × 1.6 mm recess on the
// plateau, its emitter at the bottom under a glass cover (the housing around
// them stays dark, or the pill loses its edge). White on a white body is not a
// lit look on its own, so a small cool halo sits just off the glass and a point
// light spills onto the plateau as a real LED does. The halo is blended, not
// added: additive light on a white body clips to a flat white disc. Driven by
// the same switch Control Center and the lock screen flip (`toggles.torch`).
const LED = ['FafuGBBSaHXLqhj', 'itODWJLNRbBbHzD']
const led = body.children.filter((m): m is THREE.Mesh => LED.includes(m.name))
for (const m of led) (m.material as THREE.MeshStandardMaterial).emissive.set(0xf4f7ff)
const ledAt = new THREE.Vector3(3.263, 10.675 - 5.8974, -0.64)
const glowCanvas = document.createElement('canvas')
glowCanvas.width = glowCanvas.height = 128
const g = glowCanvas.getContext('2d')!
const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
grad.addColorStop(0, 'rgba(255,255,255,1)')
grad.addColorStop(0.2, 'rgba(225,236,255,.7)')
grad.addColorStop(0.5, 'rgba(190,210,255,.18)')
grad.addColorStop(1, 'rgba(190,210,255,0)')
g.fillStyle = grad
g.fillRect(0, 0, 128, 128)
const glow = new THREE.Sprite(
  new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glowCanvas), depthWrite: false, transparent: true })
)
glow.position.copy(ledAt).z -= 0.08
glow.scale.setScalar(1.3)
body.add(glow)
const ledLight = new THREE.PointLight(0xe8eeff, 0, 6, 2)
ledLight.position.copy(ledAt).z -= 0.5
body.add(ledLight)

// Live displays: real DOM (iframes, inputs, video) placed in the scene by
// CSS3DRenderer and drawn over the WebGL canvas. The baked textures show
// underneath while the hinge moves, when a flat DOM panel can't bend.
const css = new CSS3DRenderer()
// Hidden until the first frame, with the canvas: see `shown` in the loop below.
css.domElement.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;transition:opacity 0.45s ease'
document.body.appendChild(css.domElement)
const PXCM = 0.02 // 1 CSS px = 0.2 mm, so the outer display is ~387 px wide like an iPhone
const px = (cm: number) => Math.round(cm / PXCM)
// A deep link into an app lands past the lock screen; `?arg=` reaches the app as `os.arg`.
const deep = new URLSearchParams(location.search)
lockState.locked = !deep.get('app')
function live(w: number, h: number) {
  // Pre-attach hidden roots to the renderer's camera layer: moving a live iframe reloads its document.
  const container = css.domElement.firstElementChild!.firstElementChild as HTMLElement
  const o = new CSS3DObject(os(w, h, container, deep.get('app'), deep.get('arg')))
  o.scale.setScalar(PXCM)
  return o
}
const innerLive = live(px(INNER.z), px(INNER.w))
innerLive.position.set(INNER.x + INNER.z / 2, INNER.y + INNER.w / 2, INNER_Z + 0.005)
body.add(innerLive)
// The outer panel rides the cover half: same hinge rotation as the shader.
const hinge = new THREE.Group()
hinge.position.z = HINGE_Z
body.add(hinge)
const outerLive = live(px(7.73936), px(11.2513))
outerLive.position.set(-0.23396 - 7.73936 / 2, 0.27173 - 5.8974 + 11.2513 / 2, OUTER_Z - HINGE_Z - 0.005)
outerLive.rotation.y = Math.PI
hinge.add(outerLive)
const flatten = flatPanels(css, [
  { o: innerLive, w: px(INNER.z), h: px(INNER.w) },
  { o: outerLive, w: px(7.73936), h: px(11.2513) }
])

// Tight margins around the phone so the Electron window hugs the device while
// leaving room on the right edge exclusively for the outside fold button.
const PAD = 10
const LEFT_BAND = PAD
const TOP_BAND = PAD
const BOTTOM_BAND = PAD
const RIGHT_BAND = 56

const corner = new THREE.Vector3()
const eye = new THREE.Vector3()
const right = new THREE.Vector3()
const above = new THREE.Vector3()
const behind = new THREE.Vector3()
const phoneBox = { left: 0, right: 0, top: 0, bottom: 0 }

/**
 * Fit the phone tightly into the window bounds for both unfolded and folded
 * states while preserving the orbit/zoom eye framing.
 */
function frame() {
  const { innerWidth: w, innerHeight: h } = window
  const boxW = Math.max(120, w - LEFT_BAND - RIGHT_BAND)
  const boxH = Math.max(120, h - TOP_BAND - BOTTOM_BAND)
  scene.updateMatrixWorld()
  eye.copy(camera.position).sub(controls.target).setLength(EYE.z).add(controls.target)
  right.setFromMatrixColumn(camera.matrixWorld, 0)
  above.setFromMatrixColumn(camera.matrixWorld, 1)
  behind.setFromMatrixColumn(camera.matrixWorld, 2)
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  // The turning half is measured in the hinge's own space, which is how the
  // shader turns it: subtract the axis, then let the group's matrix rotate it.
  for (const [boxes, matrix, axis] of [
    [still, body.matrixWorld, 0],
    [folds, hinge.matrixWorld, HINGE_Z]
  ] as const)
    for (const box of boxes)
      for (let i = 0; i < 8; i++) {
        corner
          .set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, (i & 4 ? box.max.z : box.min.z) - axis)
          .applyMatrix4(matrix)
          .sub(eye)
        const depth = Math.max(-corner.dot(behind), 1)
        const sx = corner.dot(right) / depth
        const sy = corner.dot(above) / depth
        minX = Math.min(minX, sx)
        maxX = Math.max(maxX, sx)
        minY = Math.min(minY, sy)
        maxY = Math.max(maxY, sy)
      }
  const spanX = Math.max(0.01, maxX - minX)
  const spanY = Math.max(0.01, maxY - minY)
  const refBoxW = w <= 760 ? 630 : boxW
  const steadyPpu = Math.min(refBoxW / 16.65, boxH / 12.6)
  const fitPpu = Math.min(boxW / (EYE.z * spanX), boxH / (EYE.z * spanY))
  const pixelsPerUnit = Math.max(8, Math.min(steadyPpu, fitPpu))
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / pixelsPerUnit / 2 / EYE.z))
  let dx: number
  if (w <= 760) {
    const rightAnchoredDx = w - RIGHT_BAND - w / 2 - maxX * EYE.z * pixelsPerUnit
    const minAllowedDx = LEFT_BAND - w / 2 - minX * EYE.z * pixelsPerUnit
    dx = Math.max(minAllowedDx, rightAnchoredDx)
  } else {
    dx = LEFT_BAND + boxW / 2 - w / 2 - ((minX + maxX) / 2) * EYE.z * pixelsPerUnit
  }
  const dy = TOP_BAND + boxH / 2 - h / 2 + ((minY + maxY) / 2) * EYE.z * pixelsPerUnit
  phoneBox.left = w / 2 + dx + minX * EYE.z * pixelsPerUnit - 6
  phoneBox.right = w / 2 + dx + maxX * EYE.z * pixelsPerUnit + 6
  phoneBox.top = h / 2 + dy - maxY * EYE.z * pixelsPerUnit - 6
  phoneBox.bottom = h / 2 + dy - minY * EYE.z * pixelsPerUnit + 6
  camera.setViewOffset(w, h, -dx, -dy, w, h)
  camera.updateProjectionMatrix()
}

function resize() {
  const { innerWidth: w, innerHeight: h } = window
  renderer.setSize(w, h)
  css.setSize(w, h)
  camera.aspect = w / h
  frame()
  if (shown) {
    renderer.render(scene, camera)
    css.render(scene, camera)
    flatten(camera)
  }
}
addEventListener('resize', resize)
resize()

// Interaction: orbit with the mouse, hinge angle from the slider (0 closed,
// 180 open). Deep links and headless renders pin state with ?deg=&yaw=<radians>.
const q = new URLSearchParams(location.search)
/** Reset pressed: the camera eases back to EYE until a drag takes over. */
let homing: Homing = free
let windowFolded = false
let passthroughIgnored = false
let draggingWindow = false
const lastPointer = { x: -1, y: -1 }

function setPassthrough(ignore: boolean) {
  if (ignore === passthroughIgnored) return
  passthroughIgnored = ignore
  getActivePhoneApi()?.setMousePassthrough(ignore)
}

function isHit(x: number, y: number): boolean {
  if (x >= phoneBox.left && x <= phoneBox.right && y >= phoneBox.top && y <= phoneBox.bottom) {
    return true
  }
  const btn = document.querySelector<HTMLElement>('[data-testid="fold-toggle-btn"]')
  if (btn) {
    const r = btn.getBoundingClientRect()
    if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) {
      return true
    }
  }
  return false
}

addEventListener('mousemove', (e) => {
  lastPointer.x = e.clientX
  lastPointer.y = e.clientY
  if (!draggingWindow && e.buttons === 0) {
    setPassthrough(!isHit(e.clientX, e.clientY))
  }
})

addEventListener(
  'pointerdown',
  () => {
    draggingWindow = true
    setPassthrough(false)
  },
  true
)

addEventListener('pointerup', (e) => {
  draggingWindow = false
  lastPointer.x = e.clientX
  lastPointer.y = e.clientY
  setPassthrough(!isHit(e.clientX, e.clientY))
})

addEventListener('pointercancel', () => {
  draggingWindow = false
})

addEventListener('blur', () => {
  draggingWindow = false
})

document.documentElement.addEventListener('mouseleave', () => {
  if (!draggingWindow) setPassthrough(true)
})

function syncWindowFolded(folded: boolean) {
  if (folded === windowFolded) return
  windowFolded = folded
  void getActivePhoneApi()?.setWindowFolded(folded)
}

const hud = mountHud({
  angle: (v) => {
    if (v > 90) syncWindowFolded(false)
    setAngle(v)
    saveView({ deg: targetAngle })
  },
  toggle: () => {
    const opening = targetAngle <= 90
    if (opening) syncWindowFolded(false)
    setAngle(opening ? 180 : 0)
    saveView({ deg: targetAngle })
  },
  flip: () => {
    targetYaw += Math.PI
    hud.yaw(targetYaw)
    saveView({ yaw: targetYaw })
  },
  home: goHome,
  reset: () => {
    // Back to the front view: yaw unwinds the short way, the camera eases home.
    targetYaw = 0
    hud.yaw(0)
    homing = nextHoming(homing, 'reset')
    saveView({ yaw: 0, az: 0, pol: Math.PI / 2, dist: EYE.z })
  },
  spin: (on) => saveView({ spin: on })
})
controls.addEventListener('start', () => {
  hud.hideHint()
  homing = nextHoming(homing, 'drag')
})
// Orbit or zoom settled, drag or wheel alike: damping keeps the camera moving
// past 'end', so the write trails 'change' until the pose actually rests.
let orbitSave = 0
controls.addEventListener('change', () => {
  clearTimeout(orbitSave)
  orbitSave = setTimeout(
    () => saveView({ az: controls.getAzimuthalAngle(), pol: controls.getPolarAngle() }),
    300
  )
})

const FOLD_MS = 640
const easeFold = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
let targetAngle = Number(q.get('deg') ?? view().deg ?? 180)
let angle = targetAngle
let foldAnim: { from: number; to: number; start: number; duration: number } | null = null
let yaw = Number(q.get('yaw') ?? view().yaw ?? 0)
let targetYaw = yaw

function setAngle(v: number, immediate = false) {
  targetAngle = Math.min(180, Math.max(0, v))
  hud.target(targetAngle)
  if (immediate || Math.abs(targetAngle - angle) < 0.05) {
    angle = targetAngle
    foldAnim = null
  } else {
    foldAnim = { from: angle, to: targetAngle, start: performance.now(), duration: FOLD_MS }
  }
}
// The buttons on the frame have keys too, in packages/shell/buttons.ts.
addEventListener('keydown', (e) => e.key === 'Escape' && goHome())
setAngle(targetAngle, true)
if (targetAngle <= 90) syncWindowFolded(true)

/**
 * Where the lead passes between the displays: above it the inner display is
 * the one in use and the cover mirrors it, below it the other way round
 * (docs/decisions.md 24). By 40° the fold has taken 94% of the inner display's
 * width and the cover has turned round to be the glass in front of you. Nothing
 * visible happens at the crossing — both displays already show the session.
 */
const HANDOVER = 40
/** The display the hinge is heading to leads: a launch that comes with a new pose lands where it will be seen. */
const lead = () => follow(targetAngle > HANDOVER)

// The pose half of the embed bridge, now that the numbers exist; messages that
// arrived during the model load are applied below, once, merged.
function pose(m: Pose) {
  if (typeof m.deg === 'number') setAngle(m.deg)
  if (typeof m.yaw === 'number') {
    // A page turns the phone to face its reader, which only holds from the front: a new yaw brings the camera home.
    if (m.yaw !== targetYaw) homing = nextHoming(homing, 'turn')
    targetYaw = m.yaw
    hud.yaw(targetYaw)
  }
  stage(m)
}
// The frame answers its load event before the displays have booted (os.tsx), so
// an app or cue that arrives early waits for them; the pose above need not.
let late: Pose | null = null
function stage(m: Pose) {
  if (!booted()) {
    if (!late) {
      setTimeout(() => {
        const l = late!
        late = null
        stage(l)
      }, 100)
    }
    late = { ...late, ...m }
    return
  }
  // An app by its home screen name, alone on the display; the empty string is Home.
  if (typeof m.app === 'string') {
    cancel()
    goHome()
    if (m.app) {
      unlockAll()
      lead()
      device.open(m.app, typeof m.arg === 'string' ? m.arg : undefined)
    }
  }
  if (m.cue) cue(m.cue)
}
if (embed.phase === 'loading') {
  const { queued } = embed
  embed = nextEmbed(embed, { type: 'ready' })
  if (Object.keys(queued).length) pose(queued)
}

if (q.has('debug')) {
  Object.assign(window, {
    __duo: {
      bend,
      phone,
      renderer,
      scene,
      camera,
      controls,
      screens,
      press: hardware.press,
      device,
      // A getter, so a test reads the live phase rather than the one at boot.
      get phases() {
        return { embed: embed.phase, homing: homing.kind, power: device.power.kind }
      }
    }
  })
}
const dir = new THREE.Vector3()
const pos = new THREE.Vector3()
/** Flat: off it the inner display is a bent surface, and only the clip below keeps its panel honest. */
const FLAT = 179
const camLocal = new THREE.Vector3()
/** The clip in flat-panel units: the shader's fold edge projected back onto the glass. */
const INNER_PANEL = { x: INNER.x, w: INNER.z, z: INNER_Z }

// The blur and darkening shaders/screen.ts ramps toward a display's free edge,
// in CSS. A live panel is flat glass and the bake is not there to help — with
// an app up it is black or showing home — so without this the app would fold to
// a hard cut where the rest of the phone folds to a soft one. Same curves as the
// shader: strongest at the free edge, gone at the hinge.
//
// The darkening is one gradient, whose alpha is honoured exactly. The blur is a
// backdrop-filter, which Chrome applies at full strength wherever its mask is
// not transparent, so one layer cannot taper. It is built up instead: `STEPS`
// layers nested from the free edge, each blurring a little, so a point is under
// as many as it is close to the edge and the variances add up to the shader's
// radius there. Every blur layer spans the whole panel and is cut by a
// clip-path, not sized to its band: a backdrop-filter mirrors the backdrop at
// its own box, so a sized layer folds the picture back at its edge, and a clip
// edge is only the small step in blur. (A mask would not do: Chrome does not
// apply mask-image to a backdrop-filter's output at all.)
const STEPS = 6
/** Alpha at band fractions 0…1 from the free edge, as gradient stops. */
const stops = (f: (v: number) => number) =>
  [0, 0.25, 0.5, 0.75, 1].map((v) => `rgba(0,0,0,${f(v).toFixed(3)}) ${v * 100}%`).join(',')
/** The shader's `pow(clamp((edge - lo) / (1 - lo)), 1.35)`, edge counted from the hinge. */
const curve = (v: number, lo: number) => Math.min(1, Math.max(0, (1 - lo - v) / (1 - lo))) ** 1.35
/**
 * The ramp for one panel: `free` is the side its free edge is on, `band` how
 * much of the width the shader's gradient spans — half the inner display, the
 * whole cover (`uiGradient` in main.ts). Returns the per-frame setter.
 */
function ramp(panel: HTMLElement, free: 'left' | 'right', band: number) {
  const dir = free === 'left' ? '90deg' : '270deg'
  /** `to` of the panel's width from the free edge, as the inset of the far side. */
  const far = (to: number) => (free === 'left' ? `0 ${100 - to}% 0 0` : `0 0 0 ${100 - to}%`)
  const layer = (css: string) => {
    const el = document.createElement('div')
    // The fold is the glass itself, so it sits over everything the OS stacks
    // (its highest layer, the power slider, is 10).
    el.style.cssText = `position:absolute;z-index:11;pointer-events:none;${css}`
    return el
  }
  // Sized to the band, so the gradient's stops are band fractions.
  const dark = layer(`inset:${far(band * 100)}`)
  const steps = Array.from({ length: STEPS }, (_, i) =>
    layer(`inset:0;clip-path:inset(${far((band * 100 * (i + 1)) / STEPS)})`)
  )
  const layers = [dark, ...steps]
  let ramped = -1
  return (motion: number) => {
    // React owns the panel's children and clears the container on its first
    // commit, which lands a frame or more after this module runs. Checked every
    // frame rather than on the way past the guard below: at a pinned angle there
    // is no way past it, and the layers would stay in the bin React threw them in.
    for (const el of layers) if (el.parentNode !== panel) panel.appendChild(el)
    if (Math.abs(motion - ramped) < 0.004) return
    ramped = motion
    for (const el of layers) el.style.display = motion > 0 ? 'block' : 'none'
    if (motion <= 0) return
    dark.style.background = `linear-gradient(${dir},${stops((v) => Math.min(1, 2 * motion * curve(v, 0.2)))})`
    // 72 texels of a 12 px/mm bake is 30 px of a 5 px/mm panel. Gaussians add
    // in variance, so the layer that reaches step `i` carries what the shader's
    // radius there has over the next step's.
    const sigma = (i: number) => (i < STEPS ? 30 * motion * curve((i + 0.5) / STEPS, 0) : 0)
    steps.forEach((el, i) => {
      el.style.backdropFilter = `blur(${Math.sqrt(Math.max(0, sigma(i) ** 2 - sigma(i + 1) ** 2)).toFixed(2)}px)`
    })
  }
}
const innerFold = ramp(innerLive.element, 'left', 0.5)
// Rotated half a turn to face out, so the cover's free edge is the panel's right.
const coverFold = ramp(outerLive.element, 'right', 1)
const smooth = (x: number) => x * x * (3 - 2 * x)

/** The cover panel answers a finger only while flat, so `coverTouch` is written on change. */
let coverTouch = true
let last = performance.now()
renderer.setAnimationLoop((now) => {
  if (embed.paused) {
    last = now
    return
  }
  // Ease toward the targets with a crisp cubic fold curve and subtle 3D perspective flourish.
  const dt = Math.min(now - last, 1000)
  const k = 1 - 0.92 ** (dt / 16.7)
  last = now
  let foldYaw = 0
  if (foldAnim) {
    const t = Math.min(1, Math.max(0, (now - foldAnim.start) / foldAnim.duration))
    const e = easeFold(t)
    angle = mix(foldAnim.from, foldAnim.to, e)
    const swing = Math.sin(t * Math.PI)
    foldYaw = swing * (foldAnim.to < foldAnim.from ? -0.15 : 0.13)
    if (t >= 1) {
      angle = foldAnim.to
      foldAnim = null
      foldYaw = 0
      if (lastPointer.x >= 0 && !draggingWindow) {
        setPassthrough(!isHit(lastPointer.x, lastPointer.y))
      }
    }
  } else {
    angle = targetAngle
  }
  yaw = Math.abs(targetYaw - yaw) < 0.005 ? targetYaw : mix(yaw, targetYaw, k)
  if (targetAngle > 90 && windowFolded) syncWindowFolded(false)
  else if (!foldAnim && targetAngle <= 90 && angle <= 0.1 && !windowFolded) syncWindowFolded(true)
  // Not while the boot screen is up: the phone turns once the OS is on the glass.
  if (hud.spinning() && booted()) targetYaw += 0.004
  hud.angle(angle)
  if (homing.kind === 'homing') {
    camera.position.lerp(EYE, k)
    if (camera.position.distanceTo(EYE) <= 0.01) homing = nextHoming(homing, 'arrived')
  }

  bend.value = ((180 - angle) / 180) * Math.PI
  hinge.rotation.y = bend.value
  phone.rotation.y = yaw + foldYaw
  // Facing you means facing the eye: a drag orbits the camera, not the phone, and still turns it as you see it.
  setPose(yaw - controls.getAzimuthalAngle(), angle)
  const closedT = smooth(Math.max(0, Math.min(1, (90 - angle) / 90)))
  hardware.tick(dt / 1000, closedT)
  const torch = toggles.torch && !device.off
  for (const m of led) (m.material as THREE.MeshStandardMaterial).emissiveIntensity = torch ? 6 : 0
  ledLight.intensity = torch ? 4 : 0
  glow.visible = torch
  // The display in use leads and the other mirrors it, so both hold the session
  // through the whole fold and nothing launches when the lead passes. By the
  // target rather than the eased angle: the lead never swings back over a
  // launch that has just landed on the display the hinge is heading to.
  lead()
  const app = busy()
  // Asleep, both displays are dark; open, the outer one sleeps on its own. Both
  // go dark under an app: the bake can only draw the shell, and a home screen
  // there would be a lie about what is running. The live panels below cover
  // whatever of them faces you.
  screens.inner.material.color.setScalar(device.asleep || (angle < FLAT && app) ? 0 : 1)
  screens.outer.material.color.setScalar(device.asleep || angle > FLAT || app ? 0 : 1)
  const shot = lockState.locked ? lockshot : home
  screens.inner.material.map = shot.inner
  screens.outer.material.map = shot.outer

  controls.update()
  frame()
  hud.orbit(controls.getAzimuthalAngle(), controls.getPolarAngle(), controls.getDistance(), yaw)
  renderer.render(scene, camera)
  if (embed.spots) {
    const spots = hardware.spots()
    const json = JSON.stringify(spots)
    if (json !== embed.spots.sent) {
      parent.postMessage({ spots }, embed.spots.to)
      embed = nextEmbed(embed, { type: 'spots-sent', json })
    }
  }
  // A DOM panel has no depth test and can't bend, so a panel stands in for the
  // bake only where the bake cannot draw what is up: the inner one flat, or
  // holding an app through the fold; the cover closed, or holding the app at
  // any angle it faces you. Everywhere else the bake draws the shell with the
  // fade the fold was designed around (decisions 2), and a live panel would
  // flatten it. Where a panel does stand in, it is ramped where the shader
  // ramps, so it is the same picture the bake would draw, live.
  const facing = (o: THREE.Object3D) =>
    o.getWorldDirection(dir).dot(camera.position.clone().sub(o.getWorldPosition(pos))) > 0
  // Open flat, the cover is off like the bake has it: from the back you should
  // see a sleeping display, not a blurred copy of the app. It fades out over the
  // last 30° so the mirror is never a pop when the fold begins.
  outerLive.visible = facing(outerLive) && (angle < 2.5 || (app && angle < FLAT))
  outerLive.element.style.opacity = Math.min(1, (FLAT - angle) / 30).toFixed(3)
  coverFold(outerLive.visible ? smooth(Math.min(1, angle / 90)) : 0)
  // The clip is what keeps the inner panel inside the half that is still
  // facing you, so it holds all the way to closed - and once it covers the
  // whole display the panel shows nothing, so it is culled rather than kept
  // as a zero-pixel composited layer for the rest of the travel.
  body.worldToLocal(camLocal.copy(camera.position))
  const clip = foldClip(bend.value, camLocal.x, camLocal.z, INNER_PANEL, HINGE_Z)
  innerLive.visible = facing(innerLive) && (angle > FLAT || app) && !panelGone(clip)
  innerLive.element.style.clipPath = clip > 0 ? `inset(0 0 0 ${(clip * 100).toFixed(2)}%)` : ''
  updateDisplays(
    { visible: innerLive.visible, active: angle > 40, angle, clip },
    {
      visible: outerLive.visible && Number(outerLive.element.style.opacity) > 0,
      active: angle <= 40,
      angle,
      clip: 0
    }
  )
  // Past half way the clip has eaten the whole band, as it has in the shader.
  innerFold(clip < 0.5 && angle < FLAT ? smooth(Math.min(1, bend.value / (Math.PI / 2))) : 0)
  // No depth test either: a turned panel would still take the clicks meant for
  // the frame drawn over it, so it is scenery until it is flat.
  const touch = angle < 2.5
  if (touch !== coverTouch) {
    coverTouch = touch
    outerLive.element.style.pointerEvents = touch ? 'auto' : 'none'
  }
  css.render(scene, camera)
  flatten(camera)
  // The first frame that has the phone in it. Until here the page is a backdrop
  // and nothing else: the canvas and the live panels fade in together, and an
  // embedding page is told it finally has a picture to show (packages/web/src/simulator.tsx).
  if (!shown) {
    shown = true
    document.body.dataset.ready = ''
    css.domElement.style.opacity = '1'
    announce({ ready: true })
  }
})
