// Lock screen with iOS-style swipe-up / tap-bar passcode entry.
// Tuned for both folded (narrow) and unfolded (wide) displays.

import { getActivePhoneApi, setPhoneSnapshot, usePhoneSnapshot } from '../../../lc/bridgeStore.ts'
import { shared } from '@duo/uikit/styles.ts'
import {
  colors,
  chrome,
  leading,
  motion,
  radius,
  shadow,
  tracking,
  typeScale,
  weight
} from '@duo/uikit/tokens.stylex.ts'
import * as stylex from '@stylexjs/stylex'
import {
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'
import { active } from '../device.ts'
import { clock, dateOf, useNow } from './clock.ts'
import { HomeBar } from './home-bar.tsx'
import { NoticeList, type Open } from './notifications.tsx'
import { flip, useToggles } from './toggles.ts'

const KEYPAD_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['0']
] as const

const KEY_LETTERS: Record<string, string> = {
  '1': '',
  '2': 'ABC',
  '3': 'DEF',
  '4': 'GHI',
  '5': 'JKL',
  '6': 'MNO',
  '7': 'PQRS',
  '8': 'TUV',
  '9': 'WXYZ',
  '0': ''
}

// SF Symbols' flashlight.off.fill and camera.fill, as strokes.
const Torch = () => (
  <svg
    viewBox="0 0 24 24"
    width={22}
    height={22}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinejoin="round"
    strokeLinecap="round"
  >
    <path d="M8 2.5h8v3.2L13.8 9.4V21a1.8 1.8 0 0 1-3.6 0V9.4L8 5.7z" />
    <path d="M8 5.7h8" />
    <circle cx="12" cy="12.6" r=".9" fill="currentColor" />
  </svg>
)
const Camera = () => (
  <svg
    viewBox="0 0 24 24"
    width={22}
    height={22}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinejoin="round"
  >
    <path d="M3.5 8.5A1.5 1.5 0 0 1 5 7h2.6l1.5-2.2h5.8L16.4 7H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z" />
    <circle cx="12" cy="12.8" r="3.4" />
  </svg>
)

// SF Symbols lock.fill.
const Padlock = () => (
  <svg viewBox="0 0 14 17" width={14} height={17} fill="currentColor">
    <path d="M3.2 7V5.2a3.8 3.8 0 0 1 7.6 0V7H9.3V5.2a2.3 2.3 0 0 0-4.6 0V7z" />
    <rect y="6.6" width="14" height="10.4" rx="2.6" />
  </svg>
)

export function LockScreen({
  wide,
  hidden,
  passcodeOpen,
  onCancelPin,
  onSwipe,
  onSwipeToPin,
  onUnlock,
  onCamera,
  onOpenNotice,
  ref
}: {
  wide: boolean
  hidden: boolean
  passcodeOpen: boolean
  onCancelPin: () => void
  onSwipe: (e: ReactPointerEvent<HTMLDivElement>) => void
  onSwipeToPin: (e: ReactPointerEvent<HTMLDivElement>, contentEl: HTMLElement) => void
  onUnlock: () => void
  onCamera: (from: HTMLElement) => void
  onOpenNotice: Open
  ref: Ref<HTMLDivElement>
}) {
  const { torch } = useToggles()
  const snap = usePhoneSnapshot()
  const cam = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const verifyTimerRef = useRef<number | null>(null)
  const resetTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const [digits, setDigits] = useState('')
  const [pinError, setPinError] = useState('')
  const [shaking, setShaking] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [emergencyInfo, setEmergencyInfo] = useState(false)
  const [closingPasscode, setClosingPasscode] = useState(false)
  const now = useNow()

  const needsPin = snap.hasPin && !snap.unlocked
  const targetLen = snap.pinLength ?? 4
  const showPasscode = needsPin && passcodeOpen

  useEffect(() => {
    return () => {
      if (verifyTimerRef.current !== null) clearTimeout(verifyTimerRef.current)
      if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current)
      if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (showPasscode) {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
      setClosingPasscode(false)
      return
    }
    setClosingPasscode(false)
    setDigits('')
    setPinError('')
    setShaking(false)
    setVerifying(false)
    setEmergencyInfo(false)
  }, [showPasscode])

  const handleCancelPin = useCallback(() => {
    if (closingPasscode) return
    setClosingPasscode(true)
    if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setClosingPasscode(false)
      onCancelPin()
    }, 200)
  }, [closingPasscode, onCancelPin])

  const submitPin = useCallback(
    async (pinValue: string) => {
      const api = getActivePhoneApi()
      if (!api) {
        setVerifying(false)
        return
      }
      try {
        const res = await api.unlockPin(pinValue)
        setPhoneSnapshot(res.snapshot)
        if (res.ok) {
          setDigits('')
          setPinError('')
          setShaking(false)
          setVerifying(false)
          onUnlock()
        } else {
          setPinError('Incorrect Passcode')
          setShaking(true)
          if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current)
          resetTimerRef.current = window.setTimeout(() => {
            setShaking(false)
            setDigits('')
            setVerifying(false)
          }, 420)
        }
      } catch {
        setPinError('Unable to verify PIN')
        setDigits('')
        setVerifying(false)
      }
    },
    [onUnlock]
  )

  const appendDigit = useCallback(
    (d: string) => {
      if (verifying || emergencyInfo) return
      setPinError('')
      setDigits((prev) => {
        if (prev.length >= targetLen) return prev
        const next = prev + d
        if (next.length === targetLen) {
          setVerifying(true)
          if (verifyTimerRef.current !== null) clearTimeout(verifyTimerRef.current)
          verifyTimerRef.current = window.setTimeout(() => {
            void submitPin(next)
          }, 110)
        }
        return next
      })
    },
    [emergencyInfo, submitPin, targetLen, verifying]
  )

  const backspaceDigit = useCallback(() => {
    if (verifying || emergencyInfo) return
    setPinError('')
    setDigits((prev) => prev.slice(0, -1))
  }, [emergencyInfo, verifying])

  useEffect(() => {
    if (!showPasscode || hidden) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (active.wide !== wide) return
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault()
        appendDigit(e.key)
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        backspaceDigit()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        if (emergencyInfo) {
          setEmergencyInfo(false)
        } else {
          handleCancelPin()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [appendDigit, backspaceDigit, emergencyInfo, handleCancelPin, hidden, showPasscode, wide])

  return (
    <div
      ref={ref}
      data-lock
      data-hidden={hidden || undefined}
      {...stylex.props(styles.lock, hidden && shared.hide)}
      onPointerDown={(e) => {
        if (showPasscode || closingPasscode) return
        if (needsPin && contentRef.current) {
          onSwipeToPin(e, contentRef.current)
        } else {
          onSwipe(e)
        }
      }}
    >
      <div
        ref={contentRef}
        {...stylex.props(styles.clockLayer, showPasscode && !closingPasscode && styles.clockLayerHidden)}
      >
        <div {...stylex.props(styles.lpad, wide ? styles.lpadWide : styles.lpadNarrow)}>
          <Padlock />
        </div>
        <div>
          <div {...stylex.props(styles.ldate, wide ? styles.ldateWide : styles.ldateNarrow)}>{dateOf(now)}</div>
          <div {...stylex.props(styles.ltime, wide ? styles.ltimeWide : styles.ltimeNarrow)}>{clock(now)}</div>
        </div>
        <NoticeList wide={wide} onOpen={onOpenNotice} />
        <div {...stylex.props(styles.lbtns, !wide && styles.lbtnsNarrow)} onPointerDown={(e) => e.stopPropagation()}>
          <div
            data-torch
            {...stylex.props(shared.glass, styles.lbtn, torch && styles.lbtnOn)}
            onClick={() => flip('torch')}
          >
            <Torch />
          </div>
          <div ref={cam} {...stylex.props(shared.glass, styles.lbtn)} onClick={() => onCamera(cam.current!)}>
            <Camera />
          </div>
        </div>
        <HomeBar />
      </div>

      {(showPasscode || closingPasscode) && (
        <div
          data-testid="passcode-screen"
          data-layout={wide ? 'unfolded' : 'folded'}
          {...stylex.props(
            styles.passOverlay,
            wide ? styles.passOverlayWide : styles.passOverlayNarrow,
            closingPasscode && styles.passOverlayOut
          )}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {emergencyInfo ? (
            <div {...stylex.props(styles.emergencyCard, styles.passHeaderIn)}>
              <div {...stylex.props(styles.emergencyTitle)}>Emergency Notice</div>
              <p {...stylex.props(styles.emergencyBody)}>
                Private roleplay companion only — not a real-world emergency service. Enter your device passcode to
                access Phone &amp; 911 Dispatch.
              </p>
              <button
                type="button"
                {...stylex.props(styles.emergencyBackBtn)}
                onClick={() => setEmergencyInfo(false)}
              >
                Back to Passcode
              </button>
            </div>
          ) : (
            <div
              {...stylex.props(
                styles.passStack,
                wide ? styles.passStackWide : styles.passStackNarrow,
                closingPasscode && styles.passStackOut
              )}
            >
              <div {...stylex.props(styles.passHeader, styles.passHeaderIn)}>
                <div {...stylex.props(styles.passTitle, wide && styles.passTitleWide)}>Enter Passcode</div>
                <div
                  data-testid="passcode-dots"
                  data-shake={shaking ? 'true' : undefined}
                  {...stylex.props(styles.dotsRow, shaking && styles.dotsShake)}
                >
                  {Array.from({ length: targetLen }, (_, idx) => (
                    <span
                      key={idx}
                      {...stylex.props(
                        styles.dot,
                        wide ? styles.dotWide : styles.dotNarrow,
                        idx < digits.length && styles.dotFilled
                      )}
                    />
                  ))}
                </div>
                <div data-testid="pin-error" {...stylex.props(styles.pinErr)}>
                  {pinError}
                </div>
              </div>

              <div {...stylex.props(styles.keypad, wide ? styles.keypadWide : styles.keypadNarrow)}>
                {KEYPAD_ROWS.map((row, rowIdx) => (
                  <div
                    key={rowIdx}
                    style={{ animationDelay: `${rowIdx * 28}ms` }}
                    {...stylex.props(
                      styles.keyRow,
                      wide ? styles.keyRowWide : styles.keyRowNarrow,
                      !closingPasscode && styles.passRowIn
                    )}
                  >
                    {row.map((d) => {
                      const letters = KEY_LETTERS[d] ?? ''
                      return (
                        <button
                          key={d}
                          type="button"
                          data-testid={`pin-key-${d}`}
                          aria-label={d}
                          disabled={verifying}
                          onClick={() => appendDigit(d)}
                          {...stylex.props(
                            styles.keyBtn,
                            wide ? styles.keyBtnWide : styles.keyBtnNarrow,
                            !letters && styles.keyBtnSingle
                          )}
                        >
                          <span {...stylex.props(styles.keyDigit)}>{d}</span>
                          {letters && <span {...stylex.props(styles.keyLetters)}>{letters}</span>}
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!emergencyInfo && (
            <div
              {...stylex.props(
                styles.bottomActions,
                wide ? styles.bottomActionsWide : styles.bottomActionsNarrow,
                !closingPasscode && styles.passActionsIn,
                closingPasscode && styles.passStackOut
              )}
            >
              <button
                type="button"
                data-testid="pin-emergency-btn"
                {...stylex.props(styles.actionBtn)}
                onClick={() => setEmergencyInfo(true)}
              >
                Emergency
              </button>
              <button
                type="button"
                data-testid="pin-cancel-btn"
                {...stylex.props(styles.actionBtn)}
                onClick={() => {
                  if (digits.length > 0) backspaceDigit()
                  else handleCancelPin()
                }}
              >
                {digits.length > 0 ? 'Delete' : 'Cancel'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const dotShake = stylex.keyframes({
  '0%, 100%': { transform: 'translateX(0)' },
  '20%': { transform: 'translateX(-10px)' },
  '40%': { transform: 'translateX(10px)' },
  '60%': { transform: 'translateX(-7px)' },
  '80%': { transform: 'translateX(7px)' }
})

const passOverlayIn = stylex.keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 }
})

const passOverlayOut = stylex.keyframes({
  from: { opacity: 1 },
  to: { opacity: 0 }
})

const passHeaderIn = stylex.keyframes({
  from: { opacity: 0, transform: 'translateY(20px) scale(0.96)' },
  to: { opacity: 1, transform: 'translateY(0) scale(1)' }
})

const passRowIn = stylex.keyframes({
  from: { opacity: 0, transform: 'translateY(24px) scale(0.92)' },
  to: { opacity: 1, transform: 'translateY(0) scale(1)' }
})

const passActionsIn = stylex.keyframes({
  from: { opacity: 0, transform: 'translateY(12px)' },
  to: { opacity: 1, transform: 'translateY(0)' }
})

const passStackOut = stylex.keyframes({
  from: { opacity: 1, transform: 'translateY(0) scale(1)' },
  to: { opacity: 0, transform: 'translateY(24px) scale(0.95)' }
})

const styles = stylex.create({
  lock: { position: 'absolute', inset: 0, zIndex: 5, textAlign: 'center', touchAction: 'none' },
  clockLayer: {
    position: 'absolute',
    inset: 0,
    transitionProperty: 'opacity, transform, filter',
    transitionDuration: '0.34s',
    transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)'
  },
  clockLayerHidden: {
    opacity: 0,
    transform: 'translateY(-28px) scale(0.94)',
    filter: 'blur(8px)',
    pointerEvents: 'none'
  },
  ldate: {
    fontSize: typeScale.subheadline,
    lineHeight: leading.subheadline,
    letterSpacing: tracking.subheadline,
    fontWeight: weight.semibold,
    textShadow: shadow.text
  },
  ldateWide: { paddingTop: 34 },
  ldateNarrow: { paddingTop: 64 },
  ltime: {
    fontWeight: weight.bold,
    lineHeight: 1,
    color: 'transparent',
    backgroundImage: chrome.clockInk,
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    filter: chrome.clockBloom
  },
  ltimeWide: { fontSize: typeScale.displayXxl, letterSpacing: -2.88 },
  ltimeNarrow: { fontSize: typeScale.displayXl, letterSpacing: -2.16 },
  lbtns: { position: 'absolute', right: 20, bottom: 22, display: 'flex', flexDirection: 'column', gap: 14 },
  lbtnsNarrow: {
    left: 0,
    right: 0,
    bottom: 44,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingLeft: 42,
    paddingRight: 42
  },
  lbtn: {
    width: 46,
    height: 46,
    borderRadius: radius.circle,
    display: 'grid',
    placeItems: 'center',
    cursor: 'pointer',
    backgroundColor: chrome.well,
    transitionProperty: 'transform, background-color, color',
    transitionDuration: `${motion.pressDuration}, .25s, .25s`,
    transform: { default: null, ':active': motion.press }
  },
  lbtnOn: { backgroundColor: colors.white, color: colors.black },
  lpad: {
    position: 'absolute',
    left: 0,
    right: 0,
    display: 'flex',
    justifyContent: 'center',
    filter: `drop-shadow(${shadow.text})`
  },
  lpadWide: { top: 13 },
  lpadNarrow: { top: 43 },

  passOverlay: {
    position: 'absolute',
    inset: 0,
    backdropFilter: 'blur(26px) saturate(145%)',
    WebkitBackdropFilter: 'blur(26px) saturate(145%)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    animationName: passOverlayIn,
    animationDuration: '0.28s',
    animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
    animationFillMode: 'both'
  },
  passOverlayOut: {
    animationName: passOverlayOut,
    animationDuration: '0.2s',
    animationTimingFunction: 'ease-in',
    animationFillMode: 'both',
    pointerEvents: 'none'
  },
  passOverlayNarrow: { backgroundColor: 'rgba(18, 25, 44, 0.34)' },
  passOverlayWide: { backgroundColor: 'rgba(0, 0, 0, 0.14)' },

  passStack: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    width: '100%'
  },
  passStackOut: {
    animationName: passStackOut,
    animationDuration: '0.2s',
    animationTimingFunction: 'ease-in',
    animationFillMode: 'both'
  },
  passHeader: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    width: '100%'
  },
  passHeaderIn: {
    animationName: passHeaderIn,
    animationDuration: '0.34s',
    animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
    animationFillMode: 'both'
  },
  passRowIn: {
    animationName: passRowIn,
    animationDuration: '0.38s',
    animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
    animationFillMode: 'both'
  },
  passActionsIn: {
    animationName: passActionsIn,
    animationDuration: '0.32s',
    animationDelay: '0.1s',
    animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
    animationFillMode: 'both'
  },
  passStackNarrow: { paddingTop: 68 },
  passStackWide: { paddingTop: 46 },

  passTitle: {
    fontSize: 20,
    lineHeight: '24px',
    fontWeight: weight.regular,
    color: colors.white,
    textShadow: '0 1px 6px rgba(0, 0, 0, 0.25)',
    marginBottom: 14
  },
  passTitleWide: { fontSize: 18, lineHeight: '22px', marginBottom: 11 },

  dotsRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18
  },
  dotsShake: {
    animationName: dotShake,
    animationDuration: '0.4s',
    animationTimingFunction: 'ease-in-out'
  },
  dot: {
    borderRadius: radius.circle,
    borderWidth: 1.5,
    borderStyle: 'solid',
    borderColor: 'rgba(255, 255, 255, 0.92)',
    backgroundColor: 'transparent',
    transitionProperty: 'background-color',
    transitionDuration: '0.1s'
  },
  dotNarrow: { width: 12, height: 12 },
  dotWide: { width: 11, height: 11 },
  dotFilled: { backgroundColor: colors.white, borderColor: colors.white },

  pinErr: {
    height: 18,
    marginTop: 7,
    marginBottom: 6,
    fontSize: typeScale.caption1,
    lineHeight: '16px',
    color: colors.white,
    opacity: 0.92,
    fontWeight: weight.medium,
    textShadow: shadow.text
  },

  keypad: { display: 'flex', flexDirection: 'column', alignItems: 'center' },
  keypadNarrow: { gap: 13 },
  keypadWide: { gap: 12 },

  keyRow: { display: 'flex', justifyContent: 'center' },
  keyRowNarrow: { gap: 22 },
  keyRowWide: { gap: 22 },

  keyBtn: {
    borderRadius: radius.circle,
    borderWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    color: colors.white,
    cursor: 'pointer',
    backdropFilter: 'blur(18px) saturate(140%)',
    WebkitBackdropFilter: 'blur(18px) saturate(140%)',
    boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.25)',
    transitionProperty: 'background-color, transform',
    transitionDuration: '0.12s',
    transform: { default: 'scale(1)', ':active': 'scale(0.95)' }
  },
  keyBtnNarrow: {
    width: 66,
    height: 66,
    backgroundColor: { default: 'rgba(255, 255, 255, 0.16)', ':active': 'rgba(255, 255, 255, 0.42)' }
  },
  keyBtnWide: {
    width: 64,
    height: 64,
    backgroundColor: { default: 'rgba(255, 255, 255, 0.20)', ':active': 'rgba(255, 255, 255, 0.44)' }
  },
  keyBtnSingle: { paddingTop: 0 },

  keyDigit: {
    fontSize: 27,
    lineHeight: '29px',
    fontWeight: weight.regular,
    letterSpacing: 0
  },
  keyLetters: {
    marginTop: 1,
    fontSize: 9,
    lineHeight: '10px',
    fontWeight: weight.semibold,
    letterSpacing: 1.4,
    opacity: 0.9
  },

  bottomActions: {
    position: 'absolute',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  bottomActionsNarrow: { left: 34, right: 34, bottom: 26 },
  bottomActionsWide: { left: 48, right: 48, bottom: 24 },

  actionBtn: {
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: colors.white,
    fontSize: typeScale.subheadline,
    fontWeight: weight.regular,
    letterSpacing: -0.2,
    cursor: 'pointer',
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 10,
    paddingRight: 10,
    textShadow: shadow.text,
    opacity: { default: 0.95, ':active': 0.5 }
  },

  emergencyCard: {
    marginTop: 'auto',
    marginBottom: 'auto',
    width: 280,
    paddingTop: 22,
    paddingRight: 20,
    paddingBottom: 22,
    paddingLeft: 20,
    borderRadius: radius.xl,
    backgroundColor: chrome.well,
    boxShadow: shadow.rim,
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    alignItems: 'center',
    color: colors.white
  },
  emergencyTitle: { fontSize: typeScale.headline, fontWeight: weight.semibold },
  emergencyBody: {
    marginTop: 0,
    marginBottom: 0,
    fontSize: typeScale.footnote,
    lineHeight: leading.footnote,
    opacity: 0.9
  },
  emergencyBackBtn: {
    borderWidth: 0,
    borderRadius: radius.pill,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 18,
    paddingRight: 18,
    backgroundColor: chrome.fill3,
    color: colors.white,
    fontSize: typeScale.subheadline,
    fontWeight: weight.semibold,
    cursor: 'pointer'
  }
})
