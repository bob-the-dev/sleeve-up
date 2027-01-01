import { useEffect, useRef, type ReactNode } from 'react'

/** How long a press must last to count as a hold, then the interval between further steps while held (ms). */
export const HOLD_DELAY = 500
export const HOLD_REPEAT = 500
export const HOLD_STEP = 10

type Props = {
  label: string
  /** +1 or -1: a tap changes life by `direction`, a hold by `direction * HOLD_STEP` per step. */
  direction: 1 | -1
  onAdjust: (amount: number) => void
  /** The change per hold step; defaults to HOLD_STEP. */
  holdStep?: number
  className?: string
  children: ReactNode
}

/** A life (or damage) tap zone: tap for ±1, hold for ±10 (or ±holdStep), repeating every HOLD_REPEAT ms while held. */
export function LifeButton({ label, direction, onAdjust, holdStep = HOLD_STEP, className, children }: Props) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef(false)
  const pressing = useRef(false)

  const stop = () => {
    clearTimeout(timer.current)
    pressing.current = false
  }
  useEffect(() => stop, [])

  const hold = () => {
    held.current = true
    onAdjust(direction * holdStep)
    timer.current = setTimeout(hold, HOLD_REPEAT)
  }

  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        // Keep receiving this pointer's events even if the finger drifts off the zone.
        event.currentTarget.setPointerCapture?.(event.pointerId)
        stop()
        pressing.current = true
        held.current = false
        timer.current = setTimeout(hold, HOLD_DELAY)
      }}
      onPointerUp={() => {
        if (!pressing.current) return
        stop()
        if (!held.current) onAdjust(direction)
      }}
      onPointerCancel={stop}
      onClick={(event) => {
        // Pointer presses are handled above; this covers keyboard activation (Enter/Space), which has no pointer.
        if (event.detail === 0) onAdjust(direction)
      }}
    >
      {children}
    </button>
  )
}
