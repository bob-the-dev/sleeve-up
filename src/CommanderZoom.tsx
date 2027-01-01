import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Commander } from './scryfall'

const CommanderCard3D = lazy(() => import('./CommanderCard3D'))

type Props = {
  playerName: string
  commander: Commander
  /** The corner card it grows out of and shrinks back into. */
  origin: HTMLElement | null
  /** The origin's on-screen rotation (seat rotation plus its tilt), in degrees. */
  originAngle: number
  /** Which way the card's bottom points when enlarged: toward the owner's half of the table. */
  endAngle: 90 | -90
  still: boolean
  /** The card is drawn and starts growing out of its corner; hide the corner card now. */
  onShown: () => void
  onClose: () => void
}

const DURATION = 420
const EASING = 'cubic-bezier(.2, .8, .2, 1)'

/** The enlarged commander card: sideways in the middle of the screen; tap anywhere to close. */
export function CommanderZoom({ playerName, commander, origin, originAngle, endAngle, still, onShown, onClose }: Props) {
  const overlay = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const closing = useRef(false)
  // Wait until the card is drawn face up, so it visibly grows out of its corner instead of popping in halfway.
  const [ready, setReady] = useState(false)

  // Turn the shorter way round from the corner card to the enlarged one.
  const end = endAngle + 360 * Math.round((originAngle - endAngle) / 360)

  const fromCorner = () => {
    const overlayRect = overlay.current!.getBoundingClientRect()
    const originRect = origin!.getBoundingClientRect()
    const dx = originRect.left + originRect.width / 2 - (overlayRect.left + overlayRect.width / 2)
    const dy = originRect.top + originRect.height / 2 - (overlayRect.top + overlayRect.height / 2)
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
    backdrop.current!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DURATION, fill: 'forwards' })
    box.current!.animate(fromCorner().reverse(), { duration: DURATION, easing: EASING, fill: 'forwards' }).finished.then(onClose, onClose)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    // The whole screen closes it; the button is for keyboard and screen reader users.
    <div ref={overlay} className="commander-zoom" onClick={close}>
      <div ref={backdrop} className="commander-zoom-backdrop" />
      <button className="visually-hidden" type="button" autoFocus>
        Close {playerName}&apos;s commander, {commander.name}
      </button>
      <div ref={box} className="commander-zoom-box" style={{ transform: `translate(-50%, -50%) rotate(${end}deg)`, visibility: ready ? undefined : 'hidden' }}>
        <Suspense fallback={null}>
          <CommanderCard3D playerName={playerName} commander={commander} still={still} variant="zoom" className="commander-zoom-card" onReady={() => setReady(true)} />
        </Suspense>
      </div>
    </div>
  )
}
