import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Commander } from './scryfall'

const CommanderCard3D = lazy(() => import('./CommanderCard3D'))

type Props = {
  playerName: string
  /** The command zone, front card first; a second card fans out behind it. */
  commanders: Commander[]
  /** Bring the card behind to the front. */
  onSwap: () => void
  /** The corner card it grows out of and shrinks back into. */
  origin: HTMLElement | null
  /** The origin's on-screen rotation (seat rotation plus its tilt), in degrees. */
  originAngle: number
  still: boolean
  autoFocus?: boolean
  trackMotion?: boolean
  motionWarning?: string
  /** The card is drawn and starts growing out of its corner; hide the corner card now. */
  onShown: () => void
  onClose: () => void
}

const DURATION = 420
const EASING = 'cubic-bezier(.2, .8, .2, 1)'

/** The enlarged commander card: centered, with its bottom toward the lower short edge. */
export function CommanderZoom({ playerName, commanders, onSwap, origin, originAngle, still, autoFocus = true, trackMotion = true, motionWarning = '', onShown, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const swapButton = useRef<HTMLButtonElement>(null)
  const closing = useRef(false)
  // Wait until the card is drawn face up, so it visibly grows out of its corner instead of popping in halfway.
  const [ready, setReady] = useState(false)
  const [view, setView] = useState(() => ({
    portrait: window.innerHeight >= window.innerWidth,
    angle: window.screen.orientation?.angle ?? window.orientation ?? 0,
  }))
  const [bottomDown, setBottomDown] = useState(true)
  const [flipped, setFlipped] = useState(false)
  const [noMotion, setNoMotion] = useState(false)
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false

  useEffect(() => {
    const update = () => setView({
      portrait: window.innerHeight >= window.innerWidth,
      angle: window.screen.orientation?.angle ?? window.orientation ?? 0,
    })
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    window.screen.orientation?.addEventListener('change', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      window.screen.orientation?.removeEventListener('change', update)
    }
  }, [])

  useEffect(() => {
    if (!trackMotion || !touch) return
    let received = false
    const update = (event: DeviceOrientationEvent) => {
      if (event.beta === null || !Number.isFinite(event.beta)) return
      received = true
      setNoMotion(false)
      // When nearly flat or exactly sideways, retain the previous edge instead of jittering.
      const vertical = Math.sin(event.beta * Math.PI / 180)
      if (Math.abs(vertical) > 0.15) setBottomDown(vertical > 0)
    }
    window.addEventListener('deviceorientation', update)
    const timer = window.setTimeout(() => { if (!received) setNoMotion(true) }, 2500)
    return () => {
      window.removeEventListener('deviceorientation', update)
      window.clearTimeout(timer)
    }
  }, [touch, trackMotion])

  // Turn the shorter way round from the corner card to the enlarged one.
  const screenAngle = ((view.angle % 360) + 360) % 360
  const matchingAngle = screenAngle % 180 === (view.portrait ? 0 : 90)
  const baseAngle = touch && matchingAngle ? -screenAngle : view.portrait ? 0 : -90
  const endAngle = baseAngle + (bottomDown ? 0 : 180) + (flipped ? 180 : 0) - (view.portrait ? 90 : 0)
  const end = endAngle + 360 * Math.round((originAngle - endAngle) / 360)

  const fromCorner = () => {
    // Both elements share the board's unrotated coordinate space, including in portrait.
    const dx = origin!.offsetLeft + origin!.offsetWidth / 2 - box.current!.offsetLeft
    const dy = origin!.offsetTop + origin!.offsetHeight / 2 - box.current!.offsetTop
    const scale = origin!.offsetHeight / box.current!.offsetHeight
    return [
      { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) rotate(${originAngle}deg) scale(${scale})` },
      { transform: `translate(-50%, -50%) rotate(${end}deg)` },
    ]
  }
  const canAnimate = () => !still && origin !== null && typeof box.current?.animate === 'function'

  useLayoutEffect(() => {
    if (!ready) return
    onShown()
    if (!canAnimate()) return
    box.current!.animate(fromCorner(), { duration: DURATION, easing: EASING })
    // Only animate on open; the origin does not move while the card is enlarged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  const close = () => {
    if (closing.current) return
    closing.current = true
    if (!canAnimate()) return onClose()
    for (const fading of [backdrop.current, swapButton.current]) fading?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DURATION, fill: 'forwards' })
    box.current!.animate(fromCorner().reverse(), { duration: DURATION, easing: EASING, fill: 'forwards' }).finished.then(onClose, onClose)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    // The whole screen closes it; the button is for keyboard and screen reader users.
    <div className="commander-zoom" onClick={close}>
      <div ref={backdrop} className="commander-zoom-backdrop" />
      <button className="visually-hidden" type="button" autoFocus={autoFocus}>
        Close {playerName}&apos;s {commanders.length > 1 ? 'commanders' : 'commander'}, {commanders.map((commander) => commander.name).join(' and ')}
      </button>
      {commanders[1] && ready && (
        <button
          ref={swapButton}
          className="commander-swap"
          type="button"
          aria-label={`Bring ${commanders[1].name} to the front`}
          onClick={(event) => {
            event.stopPropagation()
            onSwap()
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5" />
          </svg>
        </button>
      )}
      {ready && (
        <button className="commander-rotate" type="button" aria-label="Rotate commander view 180 degrees" onClick={(event) => {
          event.stopPropagation()
          setFlipped((current) => !current)
        }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6M20 5v6h-6" /></svg>
        </button>
      )}
      {(motionWarning || noMotion) && <p className="commander-motion-warning" role="status">{motionWarning || 'Motion unavailable. Use Rotate to adjust.'}</p>}
      <div
        ref={box}
        className="commander-zoom-box"
        style={{ transform: `translate(-50%, -50%) rotate(${end}deg)`, visibility: ready ? undefined : 'hidden' }}>
        <Suspense fallback={null}>
          {/* A stable order keeps each canvas in place; the classes move the cards, so a swap animates. */}
          {[...commanders].sort((a, b) => a.id.localeCompare(b.id)).map((commander) => {
            const front = commander.id === commanders[0].id
            return (
              <div
                key={commander.id}
                className={`commander-zoom-slot ${front ? 'front' : 'back'}`}
                onClick={front ? undefined : (event) => { event.stopPropagation(); onSwap() }}
              >
                <CommanderCard3D
                  playerName={playerName}
                  commander={commander}
                  still={still}
                  variant="zoom"
                  className="commander-zoom-card"
                  onReady={front ? () => setReady(true) : undefined}
                />
              </div>
            )
          })}
        </Suspense>
      </div>
    </div>
  )
}
