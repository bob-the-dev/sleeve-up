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
export function CommanderZoom({ playerName, commanders, onSwap, origin, originAngle, endAngle, still, onShown, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const swapButton = useRef<HTMLButtonElement>(null)
  const closing = useRef(false)
  // Wait until the card is drawn face up, so it visibly grows out of its corner instead of popping in halfway.
  const [ready, setReady] = useState(false)

  // Turn the shorter way round from the corner card to the enlarged one.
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
      <button className="visually-hidden" type="button" autoFocus>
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
      <div
        ref={box}
        // The card behind sticks out on the screen's right when the card's bottom points left; shift the pair to leave room for the switch button.
        className={`commander-zoom-box${commanders[1] && endAngle === 90 ? ' shifted' : ''}`}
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
