import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fetchBackImage, type Commander } from './scryfall'

type Props = {
  playerName: string
  /** The command zone, front card first; a second card fans out behind it. Back faces as far as known. */
  commanders: Commander[]
  /** Bring the card behind to the front. */
  onSwap: () => void
  /** The seat whose command zone (its `.table-seat` on the board) is lifted off the table into view. */
  seat?: number
  /** The seat's on-screen rotation, in degrees. */
  originAngle: number
  still: boolean
  autoFocus?: boolean
  trackMotion?: boolean
  /** Cards turned to their back face. */
  backShown?: string[]
  onFlip?: (id: string) => void
  /** A back face looked up for a commander saved before back faces were stored. */
  onBackFound?: (id: string, url: string | null) => void
  /** How much larger the cards are on screen once lifted, so they can be drawn that much sharper. */
  onScale?: (scale: number) => void
  /** The cards start back down to the table. */
  onClosing?: () => void
  onClose: () => void
}

/**
 * Slide out from under the slab, off the screen past the player's edge, then come back in above everything, turning
 * into view (OUT_END is the fraction of DURATION spent sliding out). The cards never pass through the life totals.
 */
const DURATION = 1000
const OUT_END = 0.42
/** Extra room past the screen edge (of the card height), for the fanned second card and the shadow. */
const CLEARANCE = 0.3
const EASING = 'cubic-bezier(.2, .8, .2, 1)'
/** Above the slabs, the player areas and the close layer (30), below the swap and flip buttons (32). */
const LIFTED_Z = '31'
/** The table's controls fade out first (`.board.zooming` in styles.css, .2s); then the cards move. */
const HIDE_MS = 200
const GROUNDED = 'drop-shadow(0 0 0 rgb(0 0 0 / 0))'
const LIFTED = 'drop-shadow(0 0 2.5rem rgb(0 0 0 / .75))'
const HELD = 'drop-shadow(0 0 1.5rem rgb(0 0 0 / .6))'

/** The enlarged command zone: the cards from the table, centered, with the front card's bottom toward the lower short edge. */
export function CommanderZoom({ playerName, commanders, onSwap, seat, originAngle, still, autoFocus = true, trackMotion = true, backShown = [], onFlip, onBackFound, onScale, onClosing, onClose }: Props) {
  const layer = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const swapButton = useRef<HTMLButtonElement>(null)
  const flipButton = useRef<HTMLButtonElement>(null)
  const closing = useRef(false)
  const opened = useRef(false)
  const [view, setView] = useState(() => ({
    portrait: window.innerHeight >= window.innerWidth,
    angle: window.screen.orientation?.angle ?? window.orientation ?? 0,
  }))
  const [bottomDown, setBottomDown] = useState(true)
  const unknownBacks = commanders.filter((commander) => commander.backImageUrl === undefined).map((commander) => commander.id).join(' ')
  const frontCard = commanders[0] as Commander | undefined
  const frontFlips = !!frontCard?.backImageUrl
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false
  // The buttons show once the cards are in place.
  const buttonDelay = still ? undefined : { animationDelay: `${HIDE_MS + DURATION * 0.8}ms` }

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
    const update = (event: DeviceOrientationEvent) => {
      if (event.beta === null || !Number.isFinite(event.beta)) return
      // When nearly flat or exactly sideways, retain the previous edge instead of jittering.
      const vertical = Math.sin(event.beta * Math.PI / 180)
      if (Math.abs(vertical) > 0.15) setBottomDown(vertical > 0)
    }
    window.addEventListener('deviceorientation', update)
    return () => window.removeEventListener('deviceorientation', update)
  }, [touch, trackMotion])

  useEffect(() => {
    let current = true
    for (const id of unknownBacks.split(' ').filter(Boolean)) {
      fetchBackImage(id).then((url) => current && onBackFound?.(id, url), () => {})
    }
    return () => { current = false }
    // Looked up once per commander; the callback may change identity every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unknownBacks])

  // Turn the shorter way round from the corner card to the enlarged one.
  const screenAngle = ((view.angle % 360) + 360) % 360
  const matchingAngle = screenAngle % 180 === (view.portrait ? 0 : 90)
  const baseAngle = touch && matchingAngle ? -screenAngle : view.portrait ? 0 : -90
  const endAngle = baseAngle + (bottomDown ? 0 : 180) - (view.portrait ? 90 : 0)
  const end = endAngle + 360 * Math.round((originAngle - endAngle) / 360)
  // The pose the cards are held in; a change (a turned phone) moves them, but opening is animated on its own.
  const pose = useRef(`${end}|${view.portrait}`)

  const seatElement = () => (seat === undefined ? null : layer.current?.parentElement?.querySelector<HTMLElement>(`:scope > .table-seat.seat-${seat + 1}`) ?? null)

  /**
   * The seat's transforms, in board space (offsets, so unaffected by the stage's own turn in portrait). They turn the
   * seat about its front card's center, so the card moves in a straight line while it turns. The cards stay life-size.
   */
  const measure = () => {
    const element = seatElement()
    const front = element?.querySelector<HTMLElement>('.commander-3d:not(.second)')
    if (!element || !front || !box.current || !layer.current || front.offsetWidth === 0) return null
    const pivot = { x: front.offsetLeft + front.offsetWidth / 2, y: front.offsetTop + front.offsetHeight / 2 }
    const center = { x: element.offsetWidth / 2, y: element.offsetHeight / 2 }
    const turn = originAngle * Math.PI / 180
    const rest = {
      x: element.offsetLeft + center.x + Math.cos(turn) * (pivot.x - center.x) - Math.sin(turn) * (pivot.y - center.y),
      y: element.offsetTop + center.y + Math.sin(turn) * (pivot.x - center.x) + Math.cos(turn) * (pivot.y - center.y),
    }
    const target = { x: layer.current.offsetLeft + layer.current.offsetWidth / 2, y: layer.current.offsetTop + layer.current.offsetHeight / 2 }
    // Out toward the player's own edge (down, from their view), where the life-size card already runs off the screen,
    // until its top edge (plus clearance) has passed the edge of the game screen.
    const height = box.current.offsetHeight
    const down = { x: -Math.sin(turn), y: Math.cos(turn) }
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: tall } = layer.current
    const screenEdge = Math.max(...[[left, top], [left + width, top], [left, top + tall], [left + width, top + tall]].map(([x, y]) => x * down.x + y * down.y))
    const away = screenEdge - (rest.x * down.x + rest.y * down.y - height / 2) + CLEARANCE * height
    const out = { x: rest.x + down.x * away, y: rest.y + down.y * away }
    const at = (point: { x: number; y: number }, angle: number) =>
      `translate(${point.x - element.offsetLeft - pivot.x}px, ${point.y - element.offsetTop - pivot.y}px) rotate(${angle}deg)`
    return {
      element,
      origin: `${pivot.x}px ${pivot.y}px`,
      // The box is the sleeve at life size, like the table card, so normally 1; >1 only if the layouts disagree.
      scale: box.current.offsetWidth / (front.offsetWidth / 1.06),
      frames: [
        { offset: 0, transform: at(rest, originAngle), zIndex: -2, filter: GROUNDED, easing: 'ease-in' },
        { offset: OUT_END, transform: at(out, originAngle), zIndex: -2, filter: GROUNDED },
        // Off screen, it moves from under the slabs to above them, unseen.
        { offset: OUT_END, transform: at(out, originAngle), zIndex: Number(LIFTED_Z), filter: LIFTED, easing: EASING },
        { offset: 1, transform: at(target, end), zIndex: Number(LIFTED_Z), filter: HELD },
      ] as Keyframe[],
    }
  }
  const canAnimate = (element: HTMLElement) => !still && typeof element.animate === 'function'
  const hold = (geometry: NonNullable<ReturnType<typeof measure>>) => {
    const { element } = geometry
    const last = geometry.frames[geometry.frames.length - 1]
    element.style.transformOrigin = geometry.origin
    element.style.transform = String(last.transform)
    element.style.zIndex = LIFTED_Z
    element.style.filter = String(last.filter)
  }

  useLayoutEffect(() => {
    const geometry = measure()
    if (!geometry) return
    const { element } = geometry
    opened.current = true
    onScale?.(geometry.scale)
    hold(geometry)
    if (canAnimate(element)) element.animate(geometry.frames, { duration: DURATION, delay: HIDE_MS, fill: 'backwards' })
    return () => {
      for (const animation of element.getAnimations?.() ?? []) animation.cancel()
      for (const property of ['transform', 'transformOrigin', 'zIndex', 'filter'] as const) element.style[property] = ''
    }
    // Lifted once, on open; later changes move the held cards below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A turned phone or resized window: move the held cards to their new place.
  useEffect(() => {
    if (pose.current === `${end}|${view.portrait}`) return
    pose.current = `${end}|${view.portrait}`
    if (!opened.current || closing.current) return
    const geometry = measure()
    if (!geometry) return
    const from = geometry.element.style.transform
    hold(geometry)
    if (canAnimate(geometry.element)) geometry.element.animate([{ transform: from }, { transform: geometry.element.style.transform }], { duration: 420, easing: EASING })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end, view.portrait])

  const close = () => {
    if (closing.current) return
    closing.current = true
    onClosing?.()
    const geometry = measure()
    if (!geometry || !canAnimate(geometry.element)) return onClose()
    for (const fading of [swapButton.current, flipButton.current]) fading?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DURATION * (1 - OUT_END), fill: 'forwards' })
    const back = geometry.frames.map((frame) => ({ ...frame, offset: 1 - (frame.offset as number) })).reverse()
    // Each segment's easing belongs to the keyframe that starts it.
    const easings = geometry.frames.map((frame) => frame.easing)
    back.forEach((frame, index) => { frame.easing = easings[back.length - 2 - index] ?? 'linear' })
    geometry.element.animate(back, { duration: DURATION, fill: 'forwards' }).finished.then(onClose, onClose)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <>
      {/* The whole screen closes it; the button is for keyboard and screen reader users. */}
      <div className="commander-zoom" onClick={close}>
        <button className="visually-hidden" type="button" autoFocus={autoFocus}>
          Close {playerName}&apos;s {commanders.length > 1 ? 'commanders' : 'commander'}, {commanders.map((commander) => commander.name).join(' and ')}
        </button>
      </div>
      {/* Above the lifted cards: the swap and flip buttons, and the box the front card is centered in. */}
      <div ref={layer} className="commander-zoom-controls">
        {commanders[1] && (
          <button
            ref={swapButton}
            className="commander-swap"
            style={buttonDelay}
            type="button"
            aria-label={`Bring ${commanders[1].name} to the front`}
            onClick={onSwap}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5" />
            </svg>
          </button>
        )}
        <div ref={box} className="commander-zoom-box" style={{ transform: `translate(-50%, -50%) rotate(${end}deg)` }}>
          {/* Inside the box, so it stays at the card's top edge however the card is turned. */}
          {frontCard && frontFlips && (
            <button
              ref={flipButton}
              className="commander-flip"
              style={buttonDelay}
              type="button"
              aria-pressed={backShown.includes(frontCard.id)}
              aria-label={`Turn ${frontCard.name} to its other face`}
              onClick={() => onFlip?.(frontCard.id)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </>
  )
}
